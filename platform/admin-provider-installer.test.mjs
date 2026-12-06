import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {ACCOUNT_PROVIDER_INVENTORY_SQL,ACCOUNT_MIGRATION_HISTORY_SQL,ACCOUNT_MIGRATION_TARGET_SQL,ACCOUNT_SIMULATOR_BASELINE_HISTORY_SQL} from './admin-account-provider-readiness.mjs';
import {SYNTHETIC_CLEANUP_VISIBILITY_SQL} from './admin-provider-hosted-acceptance.mjs';
import {installerGate,installationTransaction,VENDOR_HISTORY_FINGERPRINT_SQL} from './admin-provider-install-sql.mjs';
import {installerClients,executeProviderInstaller,boundedProviderDiagnostic,verifyProviderTransactionMode,PROVIDER_TRANSACTION_MODE_SQL,readOnlyCauseMetadata,PROVIDER_READONLY_CAUSE_SQL,readWriteProbeMetadata,PROVIDER_READWRITE_PROBE_SQL,doCapabilityProbeMetadata,PROVIDER_DO_CAPABILITY_PROBE_SQL,existingJitMetadata} from './admin-provider-installer.mjs';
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

test('actual release preflight rejects filtered generic cleanup visibility before any DDL, keys or Auth creation',async t=>{
 const tempDirectory=await mkdtemp(path.join(tmpdir(),'provider-visibility-first-'));t.after(()=>rm(tempDirectory,{recursive:true,force:true}));const calls=[],sha='a'.repeat(40);
 const fetcher=async(input,init)=>{
  const url=new URL(input);calls.push({url,init});
  if(url.hostname==='api.github.com')return Response.json({commit:{sha}});
  if(init.method==='GET'&&url.pathname.endsWith('/functions/hb-admin-accounts'))return Response.json({id:'synthetic-function-id',slug:'hb-admin-accounts',name:'hb-admin-accounts',version:1,status:'ACTIVE',verify_jwt:false,import_map:false,ezbr_sha256:'b'.repeat(64)});
  assert.equal(init.method,'POST');const body=JSON.parse(init.body);
  if(url.pathname.endsWith('/database/query')){if(body.query===PROVIDER_TRANSACTION_MODE_SQL)return Response.json([{transaction_read_only:false,default_transaction_read_only:false,in_recovery:false}]);assert.deepEqual(body,{query:SYNTHETIC_CLEANUP_VISIBILITY_SQL,read_only:false,disable_statement_timeout:false});return Response.json([{cleanup_visible:false}]);}
  assert.ok(url.pathname.endsWith('/database/query/read-only'));
  if(body.query===ACCOUNT_PROVIDER_INVENTORY_SQL)return Response.json([{inventory:{tables:['product_accounts','verified_sessions','admin_operations'].map(label=>({label,present:true,rowLevelSecurity:true})),functions:['native_private_guard','native_public_guard','admin_capabilities','admin_account','admin_accounts','admin_sessions','admin_revoke'].map(label=>({label,present:!label.startsWith('admin_'),adminOnly:label.startsWith('admin_'),serviceRoleExecute:false,anonExecute:false,authenticatedExecute:false,definitionHash:label.startsWith('admin_')?null:'c'.repeat(32)})),auditColumns:['product_id','target_session_id','affected_sessions'].map(label=>({label,present:false})),policyMarkers:['cloud_projects','cloud_revisions'].map(label=>({label,present:true,restrictive:true,sessionGuardReferenced:true}))}}]);
  if(body.query===ACCOUNT_MIGRATION_HISTORY_SQL)return Response.json([{history:{present:true,ordinaryTable:true,versionTextNotNull:true,statementsTextArray:true,nameText:true,versionPrimaryKey:true,unsupportedRequiredColumns:false}}]);
  if(body.query===ACCOUNT_MIGRATION_TARGET_SQL)return Response.json([{target_version_present:false}]);
  assert.equal(body.query,ACCOUNT_SIMULATOR_BASELINE_HISTORY_SQL);return Response.json([{baseline:['cloud_storage','product_membership','verified_cloud_policy'].map(label=>({label,versionPresent:false,nameMatches:false,statementsRecorded:false}))}]);
 };
 await assert.rejects(executeProviderInstaller({token:'synthetic',githubToken:'synthetic',sha,ref:'refs/heads/main',repository:'HephzibahBehulahHQ/AdigunControl',confirmation:'INSTALL VERIFIED SIMULATOR SIGNOUT',rootDirectory:tempDirectory,tempDirectory,supabaseCli:path.join(tempDirectory,'unused-cli'),fetcher,run:async()=>assert.fail('CLI must not run')}),error=>error.installReceipt.error==='SYNTHETIC_CLEANUP_VISIBILITY_UNCONFIRMED'&&error.installReceipt.providerWrites===false&&error.installReceipt.migrationAttempted===false);
 assert.equal(calls.some(({url})=>url.pathname.includes('/auth/')||url.pathname.endsWith('/api-keys')),false);
 assert.ok(calls.filter(({url})=>url.pathname.endsWith('/database/query')).every(({init})=>JSON.parse(init.body).query===SYNTHETIC_CLEANUP_VISIBILITY_SQL||JSON.parse(init.body).query===PROVIDER_TRANSACTION_MODE_SQL));
 assert.doesNotMatch(SYNTHETIC_CLEANUP_VISIBILITY_SQL,/\bfrom\s+(?:auth\.|public\.|adigun_simulator_private\.)/i);
});

test('provider diagnostic emits only fixed HTTP, SQLSTATE and classifiers, never raw values',async()=>{
 const hidden='PRIVATE_SQL_SCHEMA_EMAIL_TOKEN_MUST_NOT_PRINT';
 for(const body of [JSON.stringify({message:'Failed query: ERROR: 42703: '+hidden}),JSON.stringify({code:'42501',message:'must be owner of table '+hidden}),JSON.stringify({error:{code:'42804',message:hidden}})]){
  const result=boundedProviderDiagnostic(400,body);assert.equal(result.providerHttpStatus,400);assert.ok(result.providerSqlState);assert.doesNotMatch(JSON.stringify(result),new RegExp(hidden));assert.equal(Object.keys(result).length,3);
 }
 assert.equal(boundedProviderDiagnostic(400,JSON.stringify({code:'TOKEN',message:hidden})).providerSqlState,null);
 assert.equal(boundedProviderDiagnostic(400,JSON.stringify({message:'ERROR: 42703: '+hidden})).providerFailureClass,'undefined_column');
 const clients=installerClients({token:'synthetic',fetcher:async()=>new Response(JSON.stringify({message:'ERROR: 42501: permission denied for schema '+hidden}),{status:400})});
 await assert.rejects(clients.management('/database/query',{method:'POST',body:{query:'synthetic',read_only:false}}),error=>error.providerDiagnostic.providerSqlState==='42501'&&error.providerDiagnostic.providerFailureClass==='schema_permission_denied'&&!JSON.stringify(error).includes(hidden));
});

test('transaction-mode preflight exposes only booleans and stops before writes for readonly/default/recovery',async()=>{
 for(const field of ['transaction_read_only','default_transaction_read_only','in_recovery']){
  let calls=0;await assert.rejects(verifyProviderTransactionMode(async(endpoint,options)=>{calls++;assert.equal(endpoint,'/database/query');if(options.body.query===PROVIDER_READONLY_CAUSE_SQL)return [{database_size_mib:512,setting_source:'database',database_readonly_setting:true,role_readonly_setting:false,database_role_readonly_setting:false}];assert.deepEqual(options.body,{query:PROVIDER_TRANSACTION_MODE_SQL,read_only:false,disable_statement_timeout:false});return [{transaction_read_only:false,default_transaction_read_only:false,in_recovery:false,[field]:true}];}),error=>error.safeProviderInstallCode==='PROVIDER_READ_ONLY_OR_RECOVERY'&&Object.values(error.providerMode).some(Boolean));assert.equal(calls,4);
 }
 assert.deepEqual(await verifyProviderTransactionMode(async()=>[{transaction_read_only:false,default_transaction_read_only:false,in_recovery:false}]),{providerTransactionReadOnly:false,providerDefaultReadOnly:false,providerInRecovery:false});
 await assert.rejects(verifyProviderTransactionMode(async()=>[{}]),/PROVIDER_TRANSACTION_MODE_UNCONFIRMED/);
 assert.doesNotMatch(PROVIDER_TRANSACTION_MODE_SQL,/set |begin|alter|update|insert|delete/i);
});

test('readonly cause metadata exposes rounded MiB and fixed source/boolean markers only, unknown stays unknown',async()=>{
 const observed=await readOnlyCauseMetadata(async(endpoint,options)=>{assert.equal(endpoint,'/database/query');assert.deepEqual(options.body,{query:PROVIDER_READONLY_CAUSE_SQL,read_only:false,disable_statement_timeout:false});return [{database_size_mib:'512',setting_source:'database',database_readonly_setting:true,role_readonly_setting:false,database_role_readonly_setting:false,private_owner_name:'DO_NOT_PRINT'}];});
 assert.equal(observed.providerDatabaseSizeMiB,512);assert.equal(observed.providerReadOnlySettingSource,'database');assert.equal(observed.providerDatabaseReadOnlySetting,true);assert.doesNotMatch(JSON.stringify(observed),/DO_NOT_PRINT/);
 const missing=await readOnlyCauseMetadata(async()=>[{setting_source:'PRIVATE_UNKNOWN_SOURCE'}]);assert.equal(missing.providerDatabaseSizeMiB,null);assert.equal(missing.providerReadOnlySettingSource,'unknown');assert.equal(missing.providerRoleReadOnlySetting,null);
 const failed=await readOnlyCauseMetadata(async()=>{throw Error('private failure');});assert.equal(failed.providerReadOnlyCauseObserved,false);
 let calls=0;await assert.rejects(verifyProviderTransactionMode(async()=>{calls++;if(calls===1)return [{transaction_read_only:true,default_transaction_read_only:true,in_recovery:false}];throw Error('private failure');}),error=>error.providerMode.providerTransactionReadOnly===true&&error.providerMode.providerReadOnlyCauseObserved===false);assert.equal(calls,4);
 assert.doesNotMatch(PROVIDER_READONLY_CAUSE_SQL,/set |alter |delete |update |insert |sourcefile|rolname as|datname as/i);
});

test('metadata-only explicit transaction probe records role/capability evidence but readonly still always stops',async()=>{
 const probe={transaction_read_write:true,primary_not_recovery:true,schema_create:true,native_schema_usage:true,audit_owner_capable:true,is_supabase_read_only_role:false};
 const result=await readWriteProbeMetadata(async(endpoint,{body})=>{assert.equal(endpoint,'/database/query');assert.deepEqual(body,{query:PROVIDER_READWRITE_PROBE_SQL,read_only:false,disable_statement_timeout:false});return [probe];});assert.equal(result.providerReadWriteProbeObserved,true);assert.equal(result.providerExplicitReadWriteIntentObserved,true);assert.equal(result.providerIsRestrictedReadOnlyRole,false);
 const denied=await readWriteProbeMetadata(async()=>[{...probe,schema_create:false,audit_owner_capable:false,is_supabase_read_only_role:true}]);assert.equal(denied.providerWriterAuditOwner,false);assert.equal(denied.providerIsRestrictedReadOnlyRole,true);
 assert.equal((await readWriteProbeMetadata(async()=>[])).providerReadWriteProbeObserved,false);assert.equal((await readWriteProbeMetadata(async()=>{throw Error('private');})).providerWriterAuditOwner,null);
 await assert.rejects(verifyProviderTransactionMode(async(endpoint,{body})=>body.query===PROVIDER_TRANSACTION_MODE_SQL?[{transaction_read_only:true,default_transaction_read_only:true,in_recovery:false}]:body.query===PROVIDER_READONLY_CAUSE_SQL?[{database_size_mib:13,setting_source:'user',database_readonly_setting:false,role_readonly_setting:true,database_role_readonly_setting:false}]:[probe]),error=>error.safeProviderInstallCode==='PROVIDER_READ_ONLY_OR_RECOVERY'&&error.providerMode.providerExplicitReadWriteIntentObserved===true);
 assert.match(PROVIDER_READWRITE_PROBE_SQL,/^begin read write;/);assert.match(PROVIDER_READWRITE_PROBE_SQL,/rollback;$/);assert.doesNotMatch(PROVIDER_READWRITE_PROBE_SQL,/create table|alter |insert |delete |set role|set default/i);
});

test('fixed non-SELECT capability probe always throws a bounded marker and never permits installer writes',async()=>{
 for(const code of ['P9601','P9602']){
  let calls=0;const result=await doCapabilityProbeMetadata(async(endpoint,{body})=>{calls++;assert.equal(endpoint,'/database/query');assert.deepEqual(body,{query:PROVIDER_DO_CAPABILITY_PROBE_SQL,read_only:false,disable_statement_timeout:false});throw Object.assign(Error('private body'),{providerDiagnostic:boundedProviderDiagnostic(400,JSON.stringify({message:'ERROR: '+code+': private body'}))});});
  assert.equal(calls,1);assert.equal(result.providerDoProbeObserved,true);assert.equal(result.providerDoWriterCapable,code==='P9601');assert.equal(result.providerDoProbeSqlState,code);assert.doesNotMatch(JSON.stringify(result),/private body/);
 }
 assert.equal((await doCapabilityProbeMetadata(async()=>[])).providerDoProbeObserved,false);
 assert.equal((await doCapabilityProbeMetadata(async()=>{throw Error('private');})).providerDoWriterCapable,null);
 await assert.rejects(verifyProviderTransactionMode(async(endpoint,{body})=>{if(body.query===PROVIDER_TRANSACTION_MODE_SQL)return [{transaction_read_only:true,default_transaction_read_only:true,in_recovery:false}];if(body.query===PROVIDER_READONLY_CAUSE_SQL)return [];if(body.query===PROVIDER_DO_CAPABILITY_PROBE_SQL)throw Object.assign(Error('fixed'),{providerDiagnostic:{providerHttpStatus:400,providerSqlState:'P9601'}});return [];}),error=>error.safeProviderInstallCode==='PROVIDER_READ_ONLY_OR_RECOVERY'&&error.providerMode.providerDoWriterCapable===true);
 assert.match(PROVIDER_DO_CAPABILITY_PROBE_SQL,/^do /);assert.doesNotMatch(PROVIDER_DO_CAPABILITY_PROBE_SQL,/create table|alter |insert |delete |update |set role|set default|execute /i);
});

test('existing JIT inspection is GET-only metadata and never emits role/member/network values or changes config',async()=>{
 const calls=[],hidden='PRIVATE_MEMBER_OR_CIDR';const result=await existingJitMetadata(async(endpoint,options)=>{calls.push(endpoint);assert.equal(options,undefined);return endpoint==='/jit-access'?{state:'enabled',appliedSuccessfully:true}:{user_id:hidden,user_roles:[{role:'postgres',expires_at:2000,branches_only:false,allowed_networks:{allowed_cidrs:[{cidr:hidden}]}}]};},1000000);
 assert.deepEqual(calls,['/jit-access','/database/jit']);assert.equal(result.providerJitEnabled,true);assert.equal(result.providerJitPostgresMappingUnexpired,true);assert.equal(result.providerJitPostgresBranchesOnly,false);assert.doesNotMatch(JSON.stringify(result),new RegExp(hidden));
 const none=await existingJitMetadata(async endpoint=>{if(endpoint==='/jit-access')return {state:'enabled',appliedSuccessfully:true};throw Object.assign(Error('private'),{providerDiagnostic:{providerHttpStatus:406}});});assert.equal(none.providerJitPostgresMappingPresent,false);
 const disabled=await existingJitMetadata(async endpoint=>{assert.equal(endpoint,'/jit-access');return {state:'disabled'};});assert.equal(disabled.providerJitEnabled,false);assert.equal(disabled.providerJitOwnMappingObserved,false);
 const unknown=await existingJitMetadata(async()=>{throw Error('private');});assert.equal(unknown.providerJitEnabled,null);
 const clients=installerClients({token:'synthetic',fetcher:async()=>assert.fail('Cannot change mappings')});await assert.rejects(clients.management('/jit-access',{method:'POST',body:{state:'enabled'}}));await assert.rejects(clients.management('/database/jit',{method:'POST',body:{}}));
});
