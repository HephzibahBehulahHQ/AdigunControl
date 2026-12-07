import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {PRODUCT_SOURCE_SHA,SECRET_NAMES,ABSENCE_SQL,storageInstallSQL,provisionOscAccountStorage as provision} from './provision-osc-account-storage.mjs';
const sha=s=>createHash('sha256').update(s).digest('hex');
async function fixture(change={}){
 const sourceDirectory=await mkdtemp(join(tmpdir(),'osc-provider-test-'));
 await mkdir(join(sourceDirectory,'supabase/migrations'),{recursive:true});
 const source=await readFile(new URL('./product-account-prototype/adigunoscilloscope.sql',import.meta.url),'utf8');
 await writeFile(join(sourceDirectory,'supabase/migrations/20261207000100_adigunoscilloscope_product_accounts.sql'),source);
 const calls=[],written=[],token='private-management-fixture';let secretsWritten=false;
 const old={name:'EXISTING_OTHER_PRODUCT_SECRET',value:sha('private-existing-fixture')};
 const fetcher=async(url,init)=>{
  const path=new URL(url).pathname;calls.push({path,init});assert.equal(new URL(url).origin,'https://api.supabase.com');assert.equal(init.redirect,'error');assert.equal(init.headers.authorization,'Bearer '+token);
  if(path.endsWith('/functions')){assert.equal(init.method,'GET');return Response.json(change.functionExists?[{slug:'adigunoscilloscope-accounts'}]:[]);}
  if(path.endsWith('/secrets')){
   if(init.method==='GET'&&change.invalidMetadata)return Response.json([{name:'NOT_A_PUBLIC_VALUE',value:'private-real-looking-plaintext'}]);
   if(init.method==='GET')return Response.json([secretsWritten&&change.existingDrift?{...old,value:sha('changed')}:old,...(secretsWritten?written.map(x=>({name:x.name,value:sha(x.value)})):change.secretsExist?SECRET_NAMES.map(name=>({name,value:sha(name)})):[])]);
   assert.equal(init.method,'POST');const body=JSON.parse(init.body);assert.deepEqual(body.map(x=>x.name),SECRET_NAMES);assert.ok(body.every(x=>/^[a-f0-9]{72}$/.test(x.value)));
   if(change.secretDenied)return Response.json({message:token},{status:403});
   written.push(...body);secretsWritten=true;return Response.json({});
  }
  if(path.endsWith('/database/query/read-only')){
   const body=JSON.parse(init.body);
   return Response.json(body.query===ABSENCE_SQL?[{schema_absent:!change.schemaExists,functions_absent:true}]:[{receipt_matches:true,key_matches:true,all_tables_rls:true}]);
  }
  assert.ok(path.endsWith('/database/query'));assert.equal(init.method,'POST');const body=JSON.parse(init.body);
  assert.equal(body.read_only,false);assert.equal(body.disable_statement_timeout,false);assert.match(body.query,/^begin;/);assert.ok(body.query.endsWith('commit;'));
  for(const entry of written)assert.ok(!body.query.includes(entry.value));
  assert.ok(body.query.includes(sha(written[1].value)));
  return change.sqlDenied?Response.json({message:'private SQL error'},{status:400}):Response.json([]);
 };
 return {calls,written,token,sourceDirectory,sourceSha:PRODUCT_SOURCE_SHA,fetcher,source,cleanup:()=>rm(sourceDirectory,{recursive:true,force:true})};
}
test('installs only two absent product secrets and exact owned schema; preserves other secret digests and keeps client/function inactive',async()=>{
 const f=await fixture();try{
  const r=await provision(f);assert.equal(r.error,undefined);assert.equal(r.newSecretsVerified,true);assert.equal(r.existingSecretDigestsPreserved,true);assert.equal(r.schemaInstalledVerified,true);assert.equal(f.calls.length,7);
  for(const field of ['functionsDeployed','publicClientWired','realUsersCreated','emailsSent','secretsDisclosed','readyForClientIntegration'])assert.equal(r[field],false);
  for(const entry of f.written)assert.ok(!JSON.stringify(r).includes(entry.value));assert.ok(!JSON.stringify(r).includes(f.token));
 }finally{await f.cleanup();}
});
test('existing product namespace/function/secrets abort without overwriting existing state',async()=>{
 for(const change of [{functionExists:true},{schemaExists:true},{secretsExist:true}]){const f=await fixture(change);try{const r=await provision(f);assert.ok(r.error);assert.equal(r.secretWriteAttempted,false);assert.equal(r.schemaInstallAttempted,false);assert.equal(f.written.length,0);}finally{await f.cleanup();}}
});
test('missing token or unapproved source/provider cannot make a request',async()=>{
 const f=await fixture();try{
  assert.equal((await provision({...f,token:''})).credentialAvailable,false);await assert.rejects(provision({...f,sourceSha:'0'.repeat(40)}),/SOURCE_REJECTED/);await assert.rejects(provision({...f,projectRef:'other'}),/TARGET_REJECTED/);assert.equal(f.calls.length,0);
  assert.throws(()=>storageInstallSQL(f.source+'\n','a'.repeat(64)),/SOURCE_REJECTED/);
 }finally{await f.cleanup();}
});
test('secret permission denial is sanitised and never proceeds to database installation',async()=>{
 const f=await fixture({secretDenied:true});try{const r=await provision(f);assert.equal(r.providerStatus,403);assert.equal(r.schemaInstallAttempted,false);assert.equal(r.newSecretsVerified,false);assert.equal(r.error,'PRODUCT_PROVIDER_REQUEST_DENIED');assert.ok(!JSON.stringify(r).includes(f.token));assert.equal(f.calls.length,4);}finally{await f.cleanup();}
});
test('unexpected existing-secret drift blocks database work instead of repairing or deleting unrelated secrets',async()=>{
 const f=await fixture({existingDrift:true});try{const r=await provision(f);assert.equal(r.error,'EXISTING_SECRET_DRIFT');assert.equal(r.schemaInstallAttempted,false);assert.ok(f.calls.every(c=>c.init.method!=='DELETE'));}finally{await f.cleanup();}
});
test('database failure reports partial own setup honestly and never drops data or deletes secrets automatically',async()=>{
 const f=await fixture({sqlDenied:true});try{const r=await provision(f);assert.equal(r.newSecretsVerified,true);assert.equal(r.schemaInstallAttempted,true);assert.equal(r.schemaInstalledVerified,false);assert.equal(r.providerStatus,400);assert.equal(r.functionsDeployed,false);assert.ok(f.calls.every(c=>c.init.method!=='DELETE'));assert.ok(!JSON.stringify(r).includes('private SQL'));}finally{await f.cleanup();}
});

test('unknown secret metadata format is rejected without logging values or attempting any write',async()=>{
 const f=await fixture({invalidMetadata:true});try{const r=await provision(f);assert.equal(r.error,'SECRET_METADATA_UNAVAILABLE');assert.equal(r.secretWriteAttempted,false);assert.equal(r.schemaInstallAttempted,false);assert.ok(!JSON.stringify(r).includes('private-real-looking-plaintext'));}finally{await f.cleanup();}
});
