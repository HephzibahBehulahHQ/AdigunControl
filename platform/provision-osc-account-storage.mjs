import {readFile} from 'node:fs/promises';
import {createHash,randomBytes} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
export const PRODUCT_SOURCE_SHA='1e48e7844d3b1afa4f02c770a07bed98fed9f28c';
const SCHEMA_SHA='6c863141501c058011fe27245e71e43337a1a0dadc7b18bdf6855bcea7993f2c';
const PROJECT='vnckoocsookbaqalybje',SLUG='adigunoscilloscope-accounts';
export const SECRET_NAMES=Object.freeze(['ADIGUNOSCILLOSCOPE_ACCOUNT_SECRET','ADIGUNOSCILLOSCOPE_ACCOUNT_RPC_PROOF']);
export const ABSENCE_SQL="select pg_catalog.to_regnamespace('adigunoscilloscope_private') is null as schema_absent,not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and pg_catalog.left(p.proname,19)='adigunoscilloscope_') as functions_absent";
const sha=value=>createHash('sha256').update(value).digest('hex');
function gate(ok,code){if(!ok)throw Error(code);}
async function boundedJSON(response){
 const reader=response.body?.getReader();if(!reader)return null;const chunks=[];let total=0;
 try{for(;;){const{done,value}=await reader.read();if(done)break;total+=value.byteLength;gate(total<=524288,'PROVIDER_RESPONSE_UNAVAILABLE');chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});}
 if(!total)return null;try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw Error('PROVIDER_RESPONSE_UNAVAILABLE');}
}
function secretsMap(value){
 gate(Array.isArray(value),'SECRET_METADATA_UNAVAILABLE');const map=new Map();
 // Supabase CLI v2.67.1 GetSecretDigests: GET SecretResponse.value is the SHA256 digest, not plaintext.
 // Source: supabase/cli internal/secrets/list/list.go (official pinned CLI). POST value below is separately generated plaintext.
 for(const row of value){const digest=row?.value;gate(typeof row?.name==='string'&&row.name.length<=200&&/^[a-f0-9]{64}$/.test(digest||'')&&!map.has(row.name),'SECRET_METADATA_UNAVAILABLE');map.set(row.name,digest);}
 return map;
}
export function storageInstallSQL(source,proofDigest){
 gate(typeof source==='string'&&sha(source)===SCHEMA_SHA&&/^[a-f0-9]{64}$/.test(proofDigest||''),'PRODUCT_SOURCE_REJECTED');
 return `begin;
 set local lock_timeout='2s';
 set local statement_timeout='30s';
 do $product_install_guard$ begin
 if not pg_catalog.pg_try_advisory_xact_lock(607120612000001) then raise exception 'Product installation busy';end if;
 if pg_catalog.to_regnamespace('adigunoscilloscope_private') is not null or exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and pg_catalog.left(p.proname,19)='adigunoscilloscope_') then raise exception 'Product namespace already exists';end if;
 end $product_install_guard$;
 ${source}
 insert into adigunoscilloscope_private.account_worker_key(singleton,proof_hash) values(true,pg_catalog.decode('${proofDigest}','hex'));
 create table adigunoscilloscope_private.installation_receipt(singleton boolean primary key check(singleton),source_sha text not null,schema_sha text not null,proof_digest text not null);
 alter table adigunoscilloscope_private.installation_receipt enable row level security;
 revoke all on adigunoscilloscope_private.installation_receipt from public,anon,authenticated;
 insert into adigunoscilloscope_private.installation_receipt values(true,'${PRODUCT_SOURCE_SHA}','${SCHEMA_SHA}','${proofDigest}');
 notify pgrst,'reload schema';
 commit;`;
}
function verificationSQL(digest){
 gate(/^[a-f0-9]{64}$/.test(digest),'PRODUCT_SOURCE_REJECTED');
 return `select exists(select 1 from adigunoscilloscope_private.installation_receipt where singleton and source_sha='${PRODUCT_SOURCE_SHA}' and schema_sha='${SCHEMA_SHA}' and proof_digest='${digest}') as receipt_matches,exists(select 1 from adigunoscilloscope_private.account_worker_key where singleton and proof_hash=pg_catalog.decode('${digest}','hex')) as key_matches,not exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='adigunoscilloscope_private' and c.relkind='r' and not c.relrowsecurity) as all_tables_rls`;
}
export async function provisionOscAccountStorage({token,sourceDirectory,sourceSha,fetcher=fetch,random=randomBytes,projectRef=PROJECT}={}){
 gate(projectRef===PROJECT,'PRODUCT_PROVIDER_TARGET_REJECTED');
 const receipt={stage:'preflight',credentialAvailable:typeof token==='string'&&token.length>0,providerRequests:0,secretWriteAttempted:false,newSecretsVerified:false,existingSecretDigestsPreserved:false,schemaInstallAttempted:false,schemaInstalledVerified:false,functionsDeployed:false,publicClientWired:false,realUsersCreated:false,emailsSent:false,secretsDisclosed:false,readyForClientIntegration:false};
 if(!receipt.credentialAvailable)return{...receipt,error:'MANAGEMENT_CREDENTIAL_UNAVAILABLE'};
 gate(sourceSha===PRODUCT_SOURCE_SHA&&typeof sourceDirectory==='string','PRODUCT_SOURCE_REJECTED');
 const source=await readFile(resolve(sourceDirectory,'supabase/migrations/20261207000100_adigunoscilloscope_product_accounts.sql'),'utf8');
 gate(sha(source)===SCHEMA_SHA,'PRODUCT_SOURCE_REJECTED');
 let providerStatus;
 async function request(endpoint,method='GET',body){
  gate(['/functions','/secrets','/database/query/read-only','/database/query'].includes(endpoint),'PROVIDER_REQUEST_REJECTED');
  receipt.providerRequests++;
  const response=await fetcher('https://api.supabase.com/v1/projects/'+PROJECT+endpoint,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),redirect:'error',signal:AbortSignal.timeout(45000)});
  providerStatus=response.status;
  if(!response.ok){await response.body?.cancel().catch(()=>{});throw Error('PRODUCT_PROVIDER_REQUEST_DENIED');}
  return boundedJSON(response);
 }
 try{
  const functions=await request('/functions');gate(Array.isArray(functions)&&!functions.some(f=>f?.slug===SLUG),'PRODUCT_FUNCTION_ALREADY_PRESENT');
  const rows=await request('/database/query/read-only','POST',{query:ABSENCE_SQL});gate(Array.isArray(rows)&&rows.length===1&&rows[0].schema_absent===true&&rows[0].functions_absent===true,'PRODUCT_NAMESPACE_NOT_ABSENT');
  const before=secretsMap(await request('/secrets'));gate(SECRET_NAMES.every(name=>!before.has(name)),'PRODUCT_SECRETS_ALREADY_PRESENT');
  const values=SECRET_NAMES.map(name=>({name,value:random(36).toString('hex')}));gate(values.every(s=>/^[a-f0-9]{72}$/.test(s.value))&&values[0].value!==values[1].value,'SECURE_RANDOM_UNAVAILABLE');
  receipt.stage='new-product-secrets';receipt.secretWriteAttempted=true;
  await request('/secrets','POST',values);
  const after=secretsMap(await request('/secrets'));
  gate([...before].every(([name,digest])=>after.get(name)===digest),'EXISTING_SECRET_DRIFT');receipt.existingSecretDigestsPreserved=true;
  gate(after.size===before.size+2&&values.every(s=>after.get(s.name)===sha(s.value)),'NEW_PRODUCT_SECRETS_UNCONFIRMED');receipt.newSecretsVerified=true;
  const proofDigest=after.get(SECRET_NAMES[1]);
  // Only hashes leave this process in SQL. Plain secrets exist only in memory/provider.
  for(const entry of values)entry.value='';
  receipt.stage='new-product-schema';receipt.schemaInstallAttempted=true;
  await request('/database/query','POST',{query:storageInstallSQL(source,proofDigest),read_only:false,disable_statement_timeout:false});
  const verified=await request('/database/query/read-only','POST',{query:verificationSQL(proofDigest)});
  gate(Array.isArray(verified)&&verified.length===1&&verified[0].receipt_matches===true&&verified[0].key_matches===true&&verified[0].all_tables_rls===true,'PRODUCT_SCHEMA_INSTALL_UNCONFIRMED');
  receipt.schemaInstalledVerified=true;receipt.stage='storage-installed-function-not-deployed';
  return receipt;
 }catch(error){
  const allowed=['PRODUCT_FUNCTION_ALREADY_PRESENT','PRODUCT_NAMESPACE_NOT_ABSENT','PRODUCT_SECRETS_ALREADY_PRESENT','SECRET_METADATA_UNAVAILABLE','SECURE_RANDOM_UNAVAILABLE','EXISTING_SECRET_DRIFT','NEW_PRODUCT_SECRETS_UNCONFIRMED','PRODUCT_SCHEMA_INSTALL_UNCONFIRMED','PRODUCT_PROVIDER_REQUEST_DENIED','PROVIDER_RESPONSE_UNAVAILABLE'];
  return{...receipt,error:allowed.includes(error?.message)?error.message:'PRODUCT_STORAGE_INSTALL_UNCONFIRMED',...(providerStatus?{providerStatus}:{})};
 }
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const sourceDirectory=process.env.PRODUCT_SOURCE_ROOT;
 let receipt;
 try{gate(typeof sourceDirectory==='string','PRODUCT_SOURCE_REJECTED');const sourceSha=execFileSync('git',['rev-parse','HEAD'],{cwd:sourceDirectory,encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();receipt=await provisionOscAccountStorage({token:process.env.SUPABASE_ACCESS_TOKEN,sourceDirectory,sourceSha});}
 catch{receipt={error:'PRODUCT_STORAGE_INSTALL_NOT_STARTED',functionsDeployed:false,readyForClientIntegration:false};}
 console.log(JSON.stringify(receipt,null,2));if(!receipt.schemaInstalledVerified)process.exitCode=1;
}
