import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {installerGate,installationTransaction,VENDOR_HISTORY_FINGERPRINT_SQL} from './admin-provider-install-sql.mjs';
import {installerClients,executeProviderInstaller} from './admin-provider-installer.mjs';
const ready={readOnly:true,credentialAvailable:true,functionMetadataObserved:true,functionAuthSettingKnown:true,functionImportMapSettingKnown:true,functionSourceIdentityObserved:true,offlinePackageCompatible:true,schemaMetadataObserved:true,nativeMembershipTablesObserved:true,nativeSessionGuardsObserved:true,nativeCloudPolicyMarkersObserved:true,adapterRpcInventoryAbsent:true,productAuditColumnsAbsent:true,legacyAuditTableObserved:true,migrationHistoryPresent:true,migrationHistoryShapeCompatible:true,migrationTargetVersionChecked:true,simulatorBaselineHistoryChecked:true,simulatorBaselineUntracked:true,adapterRpcInventoryPartial:false,productAuditColumnsPartial:false,migrationTargetVersionPresent:false,simulatorBaselineHistoryPartial:false,simulatorBaselineVersionsPresent:false,simulatorBaselineNameMismatch:false};
test('installer accepts only verified first install with explicitly preserved manual baseline',()=>{
 installerGate(ready);
 for(const field of Object.keys(ready)){assert.throws(()=>installerGate({...ready,[field]:!ready[field]}));}
 assert.throws(()=>installerGate({...ready,error:'unavailable'}));assert.throws(()=>installationTransaction(Buffer.from('not canonical private source'),{}),/HASH_REJECTED/);
 assert.doesNotMatch(VENDOR_HISTORY_FINGERPRINT_SQL,/statements/);
});
test('fixed provider client rejects secret mutations, other projects and unknown account endpoints',async()=>{
 let called=false;const clients=installerClients({token:'synthetic-management-token',fetcher:async()=>{called=true;return Response.json({});}});
 for(const path of ['/secrets','/api-keys/new','/functions/other','/database/migrations'])await assert.rejects(clients.management(path,{method:'POST',body:{}}));
 for(const path of ['/auth/v1/admin/users/not-uuid','/rest/v1/private_other_product','https://evil.test'])await assert.rejects(clients.project(path,{key:'synthetic'}));assert.equal(called,false);
});
test('invalid release context rejects before provider or CLI actions',async()=>{
 let called=false;await assert.rejects(executeProviderInstaller({ref:'refs/heads/work',fetcher:async()=>{called=true;},run:async()=>{called=true;}}),error=>error.installReceipt.error==='INSTALL_CONTEXT_REJECTED'&&error.installReceipt.providerWrites===false);assert.equal(called,false);
});
test('private provider errors are sanitized, while expected SQL error codes remain bounded',async()=>{
 const hidden='PRIVATE_BODY_MUST_NOT_PRINT';const clients=installerClients({token:'synthetic',fetcher:async()=>new Response(JSON.stringify({code:'42501',message:hidden}),{status:403})});
 await assert.rejects(clients.project('/rest/v1/rpc/hb_admin_simulator_revoke',{method:'POST',key:'synthetic',body:{}}),error=>error.providerCode==='42501'&&!error.message.includes(hidden));
 await assert.rejects(clients.management('/functions/hb-admin-accounts'),error=>!error.message.includes(hidden));
});
test('source installer has no vendor-history mutation, real Owner test, keys generation, or automatic deployment retry',async()=>{
 const sql=await readFile(new URL('./admin-provider-install-sql.mjs',import.meta.url),'utf8'),source=await readFile(new URL('./admin-provider-installer.mjs',import.meta.url),'utf8'),workflow=await readFile(new URL('../.github/workflows/admin-provider-install.yml',import.meta.url),'utf8');
 assert.doesNotMatch(sql,/(?:insert into|update|delete from|create table)[^;]*supabase_migrations/i);assert.match(sql,/pg_advisory_xact_lock/);assert.match(sql,/lock_timeout/);
 assert.match(source,/version==='2.67.1'/);assert.match(source,/--use-api/);assert.doesNotMatch(source,/secrets set|api-keys.*method:'POST'|wrangler deploy/);
 assert.match(workflow,/environment: supabase/);assert.match(workflow,/public-provider-handoff\/recipient.json/);assert.doesNotMatch(workflow,/upload-artifact[\s\S]*path:.*private-provider-handoff/);
});

test('provider client handles successful empty-body cloud mutations and hard-delete cleanup',async()=>{
 const clients=installerClients({token:'synthetic',fetcher:async()=>new Response(null,{status:204})});
 assert.equal(await clients.project('/rest/v1/adigun_simulator_cloud_projects',{method:'POST',key:'synthetic',body:{}}),null);
 assert.equal(await clients.project('/auth/v1/admin/users/00000000-0000-0000-0000-000000000022',{method:'DELETE',key:'synthetic'}),null);
});
