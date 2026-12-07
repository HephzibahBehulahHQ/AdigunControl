import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ABSENCE_SQL,prototypeSource,rollbackProbeSQL,probeProductAccountSchema as probe} from './product-account-schema-probe.mjs';
function fixture(extra={}){
 const calls=[],token='private-management-fixture';
 const fetcher=async(url,init)=>{
  calls.push({url,init});assert.equal(new URL(url).origin,'https://api.supabase.com');assert.equal(init.redirect,'error');assert.equal(init.headers.authorization,'Bearer '+token);
  if(url.endsWith('/read-only')){assert.deepEqual(JSON.parse(init.body),{query:ABSENCE_SQL});return extra.absence?.()??Response.json([{schema_absent:true,functions_absent:true}]);}
  assert.ok(url.endsWith('/database/query'));const body=JSON.parse(init.body);assert.equal(body.read_only,false);assert.equal(body.disable_statement_timeout,false);assert.match(body.query,/EXPECTED_PRODUCT_ACCOUNT_ROLLBACK/);
  return extra.result?.()??Response.json({code:'P7998',message:'EXPECTED_PRODUCT_ACCOUNT_ROLLBACK'},{status:400});
 };return {token,fetcher,calls};
}
test('canonical schema is enclosed in an unconditional error rollback, with fixed absent-namespace and private-ACL gates',async()=>{
 const source=await prototypeSource(),sql=rollbackProbeSQL(source);
 assert.ok(sql.startsWith('do $product_probe$'));assert.match(sql,/execute \$product_schema\$/);
 assert.ok(sql.endsWith("raise exception using errcode='P7998',message='EXPECTED_PRODUCT_ACCOUNT_ROLLBACK';\nend $product_probe$;"));
 assert.match(sql,/pg_try_advisory_xact_lock/);assert.match(sql,/has_table_privilege/);assert.match(sql,/240000/);
 assert.doesNotMatch(source,/\b(commit|rollback|drop\s+(?:schema|table)|alter\s+role)\b/i);
 assert.throws(()=>rollbackProbeSQL(source+'\n'),/SOURCE_REJECTED/);
});
test('successful probe requires actual rollback error AND a subsequent absent-schema check',async()=>{
 const f=fixture(),r=await probe(f);assert.equal(f.calls.length,3);assert.equal(r.expectedRollbackObserved,true);assert.equal(r.namespaceAbsenceVerified,true);assert.equal(r.persistentSchemaChanges,false);
 for(const field of ['realUsersTargeted','functionsDeployed','secretsInstalled','readyForClientIntegration'])assert.equal(r[field],false);
 assert.doesNotMatch(JSON.stringify(r),new RegExp(f.token));
});
test('existing namespace, missing credential or wrong project never attempts DDL',async()=>{
 const f=fixture({absence:()=>Response.json([{schema_absent:false,functions_absent:true}])});const r=await probe(f);assert.equal(r.transactionProbeAttempted,false);assert.equal(f.calls.length,1);
 const missing=fixture();assert.equal((await probe({...missing,token:''})).credentialAvailable,false);assert.equal(missing.calls.length,0);
 await assert.rejects(probe({...missing,projectRef:'other'}),/TARGET_REJECTED/);assert.equal(missing.calls.length,0);
});
test('SQL errors or unexpected success never count as validated; provider details stay private',async()=>{
 for(const result of [()=>Response.json({code:'42702',message:'private engine details'},{status:400}),()=>Response.json([])]){
  const f=fixture({result});const r=await probe(f);assert.equal(r.expectedRollbackObserved,false);assert.equal(r.error,'PROTOTYPE_SCHEMA_NOT_VALIDATED');assert.equal(r.namespaceAbsenceVerified,true);assert.doesNotMatch(JSON.stringify(r),/private engine/);
 }
 const f=fixture({result:()=>Response.json({message:'Failed to run sql query: ERROR: P7998: EXPECTED_PRODUCT_ACCOUNT_ROLLBACK\nCONTEXT: private details'},{status:400})});assert.equal((await probe(f)).expectedRollbackObserved,true);
});
