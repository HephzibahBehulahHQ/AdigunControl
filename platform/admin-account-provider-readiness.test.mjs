import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {ACCOUNT_PROVIDER_INVENTORY_SQL,ACCOUNT_MIGRATION_HISTORY_SQL,ACCOUNT_MIGRATION_TARGET_SQL,ACCOUNT_SIMULATOR_BASELINE_HISTORY_SQL,summarizeSimulatorBaselineHistory,inspectAccountProvider,summarizeAccountProviderInventory,summarizeMigrationHistory} from './admin-account-provider-readiness.mjs';
const privateValue='PRIVATE_PROVIDER_VALUE_NOT_TO_BE_PRINTED';
function inventory({installed=true}={}){
 return {tables:['product_accounts','verified_sessions','admin_operations'].map(label=>({label,present:true,rowLevelSecurity:true})),
 functions:['native_private_guard','native_public_guard','admin_capabilities','admin_account','admin_accounts','admin_sessions','admin_revoke'].map(label=>({label,present:installed||!label.startsWith('admin_'),adminOnly:label.startsWith('admin_'),serviceRoleExecute:true,anonExecute:!label.startsWith('admin_'),authenticatedExecute:!label.startsWith('admin_'),definitionHash:'a'.repeat(32)})),
 auditColumns:['product_id','target_session_id','affected_sessions'].map(label=>({label,present:installed})),policyMarkers:['cloud_projects','cloud_revisions'].map(label=>({label,present:true,restrictive:true,sessionGuardReferenced:true}))};
}
const metadata={id:privateValue,slug:'hb-admin-accounts',name:'hb-admin-accounts',status:'ACTIVE',version:7,verify_jwt:false,import_map:false,entrypoint_path:privateValue,ezbr_sha256:'b'.repeat(64)};
const history=(present=false)=>({present,ordinaryTable:present,versionTextNotNull:present,statementsTextArray:present,nameText:present,versionPrimaryKey:present,unsupportedRequiredColumns:false});
const baseline=()=>['cloud_storage','product_membership','verified_cloud_policy'].map(label=>({label,versionPresent:true,nameMatches:true,statementsRecorded:true}));
function fixture({functionResponse=()=>Response.json(metadata),schemaResponse=()=>Response.json([{inventory:inventory()}]),historyResponse=()=>Response.json([{history:history()}]),targetResponse=()=>Response.json([{target_version_present:false}]),baselineResponse=()=>Response.json([{baseline:baseline()}])}={}){
 const calls=[],privateFiles=[];
 const fetcher=async(input,init)=>{
  const url=new URL(input);calls.push({url,init});assert.equal(url.hostname,'api.supabase.com');assert.equal(init.redirect,'error');assert.equal(init.headers.authorization,'Bearer '+privateValue);
  if(url.pathname==='/v1/projects/vnckoocsookbaqalybje/functions/hb-admin-accounts'){assert.equal(init.method,'GET');return functionResponse();}
  assert.equal(url.pathname,'/v1/projects/vnckoocsookbaqalybje/database/query/read-only');assert.equal(init.method,'POST');const body=JSON.parse(init.body);assert.equal(body.disable_statement_timeout,false);assert.deepEqual(Object.keys(body).sort(),['disable_statement_timeout','query']);if(body.query===ACCOUNT_PROVIDER_INVENTORY_SQL)return schemaResponse();if(body.query===ACCOUNT_MIGRATION_HISTORY_SQL)return historyResponse();if(body.query===ACCOUNT_MIGRATION_TARGET_SQL)return targetResponse();assert.equal(body.query,ACCOUNT_SIMULATOR_BASELINE_HISTORY_SQL);return baselineResponse();
 };
 return {calls,privateFiles,options:{token:privateValue,fetcher,persistEvidence:async(name,value)=>{privateFiles.push({name,value});}}};
}
test('readiness uses exactly fixed metadata GET and dedicated read-only SQL POST with no user rows or secret API',async()=>{
 const f=fixture();const receipt=await inspectAccountProvider(f.options);assert.equal(f.calls.length,3);assert.equal(receipt.providerRequests,3);assert.equal(receipt.functionMetadataObserved,true);assert.equal(receipt.offlinePackageCompatible,true);assert.equal(receipt.schemaMetadataObserved,true);assert.equal(receipt.adapterPrivilegeBoundaryObserved,true);assert.equal(receipt.readyForMutation,false);assert.equal(receipt.userRecordsRead,false);assert.equal(receipt.secretValuesRead,false);assert.equal(receipt.databaseWrites,false);
 assert.equal(f.privateFiles.length,3);assert.equal(f.privateFiles[0].value.verify_jwt,false);assert.equal(f.privateFiles[0].value.entrypoint_path,privateValue);
 assert.doesNotMatch(JSON.stringify(receipt),new RegExp(privateValue));assert.doesNotMatch(JSON.stringify(receipt),/vnckoocsookbaqalybje|entrypoint_path|definitionHash/);assert.match(receipt.providerApiContract,/Beta/);
 assert.doesNotMatch(ACCOUNT_PROVIDER_INVENTORY_SQL,/\b(insert|update|delete|create|alter|drop|truncate|grant|revoke|call|execute)\b(?!')/i);
 assert.doesNotMatch(ACCOUNT_PROVIDER_INVENTORY_SQL,/\bfrom\s+(?:auth\.|adigun_simulator_private\.|public\.)/i);
});
test('missing token and unknown project/function fail before network or private evidence writes',async()=>{
 const f=fixture();const result=await inspectAccountProvider({...f.options,token:''});assert.equal(result.error,'SUPABASE_MANAGEMENT_CREDENTIAL_UNAVAILABLE');assert.equal(result.credentialAvailable,false);assert.equal(f.calls.length,0);
 for(const changed of [{projectRef:'other-project'},{functionSlug:'other-function'},{projectRef:'../secrets'}])await assert.rejects(inspectAccountProvider({...f.options,...changed}),/ACCOUNT_PROVIDER_TARGET_REJECTED/);
 assert.equal(f.privateFiles.length,0);
});
test('missing deployed adapters or policy markers remain unavailable metadata, never fake user counts',async()=>{
 const f=fixture({schemaResponse:()=>Response.json([{inventory:inventory({installed:false})}])});const receipt=await inspectAccountProvider(f.options);assert.equal(receipt.schemaMetadataObserved,true);assert.equal(receipt.adapterRpcInventoryComplete,false);assert.equal(receipt.adapterPrivilegeBoundaryObserved,false);assert.equal(receipt.productAuditColumnsObserved,false);assert.equal(receipt.nativeMembershipTablesObserved,true);assert.equal(Object.hasOwn(receipt,'users'),false);
 const data=inventory();data.policyMarkers[0].sessionGuardReferenced=false;assert.equal(summarizeAccountProviderInventory(data).nativeCloudPolicyMarkersObserved,false);
});
test('unknown auth/import metadata is preserved privately but never assumed compatible',async()=>{
 const raw={...metadata};delete raw.verify_jwt;delete raw.import_map;
 const f=fixture({functionResponse:()=>Response.json(raw)});const result=await inspectAccountProvider(f.options);assert.equal(result.functionMetadataObserved,true);assert.equal(result.functionAuthSettingKnown,false);assert.equal(result.functionImportMapSettingKnown,false);assert.equal(result.offlinePackageCompatible,false);assert.equal(result.schemaMetadataObserved,true);
});
test('schema privilege gaps and malformed/duplicate rows fail closed',async()=>{
 const data=inventory();data.functions.find(row=>row.label==='admin_revoke').anonExecute=true;assert.equal(summarizeAccountProviderInventory(data).adapterPrivilegeBoundaryObserved,false);
 for(const change of [i=>{i.functions.push(i.functions[0]);},i=>{delete i.tables[0].present;},i=>{i.functions[2].adminOnly=false;},i=>{i.functions[2].definitionHash='unknown';}]){const data=inventory();change(data);const f=fixture({schemaResponse:()=>Response.json([{inventory:data}])});const receipt=await inspectAccountProvider(f.options);assert.equal(receipt.schemaMetadataObserved,false);assert.equal(receipt.error,'SCHEMA_METADATA_UNAVAILABLE');assert.equal(f.calls.length,2);}
});
test('provider denials, redirects, oversized and raw errors never print private data or retry writes',async()=>{
 for(const response of [()=>new Response(privateValue,{status:403}),()=>new Response(null,{status:302,headers:{location:'https://example.test/'+privateValue}}),()=>Response.json({slug:'wrong',privateValue}),()=>new Response('x'.repeat(257*1024),{headers:{'content-type':'application/json'}})]){
  const f=fixture({functionResponse:response});const result=await inspectAccountProvider(f.options);assert.equal(result.error,'FUNCTION_METADATA_UNAVAILABLE');assert.equal(f.calls.length,1);assert.doesNotMatch(JSON.stringify(result),new RegExp(privateValue));
 }
 const f=fixture({schemaResponse:()=>{throw Error(privateValue);}});const result=await inspectAccountProvider(f.options);assert.equal(result.error,'SCHEMA_METADATA_UNAVAILABLE');assert.equal(result.functionMetadataObserved,true);assert.equal(result.schemaMetadataObserved,false);assert.doesNotMatch(JSON.stringify(result),new RegExp(privateValue));
});
test('manual readiness workflow has no deploy, migrations, secret reads, packages or public artifacts',async()=>{
 const workflow=await readFile(new URL('../.github/workflows/admin-account-provider-readiness.yml',import.meta.url),'utf8');assert.match(workflow,/workflow_dispatch:/);assert.match(workflow,/github\.ref == 'refs\/heads\/main'/);assert.match(workflow,/secrets\.SUPABASE_ACCESS_TOKEN/);assert.match(workflow,/environment: supabase/);assert.doesNotMatch(workflow,/CLOUDFLARE_API_TOKEN|environment: cloudflare-production/);assert.doesNotMatch(workflow,/upload-artifact|npm install|db push|functions deploy|secrets set|wrangler deploy/);
 const source=await readFile(new URL('./admin-account-provider-readiness.mjs',import.meta.url),'utf8');assert.match(source,/mode:0o600,flag:'wx'/);assert.match(source,/fs\.chmod\(directory,0o700\)/);assert.doesNotMatch(source,/\/projects\/.*\/secrets|read_only:false/);
});

test('all five adapter RPCs and all three audit columns distinguish absent from partial and complete',()=>{
 const absent=summarizeAccountProviderInventory(inventory({installed:false}));assert.equal(absent.adapterRpcInventoryAbsent,true);assert.equal(absent.adapterRpcInventoryPartial,false);assert.equal(absent.productAuditColumnsAbsent,true);assert.equal(absent.productAuditColumnsPartial,false);
 const partial=inventory({installed:false});partial.functions.find(row=>row.label==='admin_account').present=true;partial.auditColumns[0].present=true;
 const result=summarizeAccountProviderInventory(partial);assert.equal(result.adapterRpcInventoryAbsent,false);assert.equal(result.adapterRpcInventoryPartial,true);assert.equal(result.adapterRpcInventoryComplete,false);assert.equal(result.productAuditColumnsAbsent,false);assert.equal(result.productAuditColumnsPartial,true);
 const complete=summarizeAccountProviderInventory(inventory());assert.equal(complete.adapterRpcInventoryAbsent,false);assert.equal(complete.adapterRpcInventoryPartial,false);assert.equal(complete.adapterRpcInventoryComplete,true);
});
test('migration target metadata is queried only after verified existing history shape',async()=>{
 for(const value of [false,true]){
  const f=fixture({historyResponse:()=>Response.json([{history:history(true)}]),targetResponse:()=>Response.json([{target_version_present:value}])});const result=await inspectAccountProvider(f.options);
  assert.equal(result.migrationHistoryShapeCompatible,true);assert.equal(result.migrationTargetVersionChecked,true);assert.equal(result.migrationTargetVersionPresent,value);assert.equal(f.calls.length,5);assert.equal(f.privateFiles.length,5);assert.equal(result.databaseWrites,false);
 }
 const missing=fixture();const result=await inspectAccountProvider(missing.options);assert.equal(result.migrationHistoryMetadataObserved,true);assert.equal(result.migrationHistoryPresent,false);assert.equal(result.migrationTargetVersionChecked,false);assert.equal(missing.calls.length,3);
});
test('missing/unknown/incompatible history and denied target lookup never assume migration readiness',async()=>{
 for(const patch of [{versionPrimaryKey:false},{statementsTextArray:false},{unsupportedRequiredColumns:true},{ordinaryTable:false}])assert.equal(summarizeMigrationHistory({...history(true),...patch}).migrationHistoryShapeCompatible,false);
 const invalid=history(true);delete invalid.versionTextNotNull;assert.throws(()=>summarizeMigrationHistory(invalid),/UNCONFIRMED/);
 const f=fixture({historyResponse:()=>new Response(privateValue,{status:403})});const result=await inspectAccountProvider(f.options);assert.equal(result.error,'MIGRATION_HISTORY_METADATA_UNAVAILABLE');assert.equal(result.migrationHistoryMetadataObserved,false);assert.equal(result.schemaMetadataObserved,true);assert.equal(f.calls.length,3);
 const g=fixture({historyResponse:()=>Response.json([{history:history(true)}]),targetResponse:()=>new Response(privateValue,{status:403})});const denied=await inspectAccountProvider(g.options);assert.equal(denied.error,'MIGRATION_TARGET_VERSION_UNAVAILABLE');assert.equal(denied.migrationTargetVersionChecked,false);assert.doesNotMatch(JSON.stringify(denied),new RegExp(privateValue));
 assert.doesNotMatch(ACCOUNT_MIGRATION_HISTORY_SQL,/pg_get_functiondef|select\s+statements\b/i);
 assert.equal(ACCOUNT_MIGRATION_TARGET_SQL,"select exists(select 1 from supabase_migrations.schema_migrations where version='20261206180000') as target_version_present");
});

test('Simulator baseline tracking is proven per canonical version/name, not borrowed from another product',async()=>{
 const good=summarizeSimulatorBaselineHistory(baseline());assert.equal(good.simulatorBaselineVersionsPresent,true);assert.equal(good.simulatorBaselineNamesMatch,true);assert.equal(good.simulatorBaselineUntracked,false);
 const missing=baseline().map(row=>({...row,versionPresent:false,nameMatches:false,statementsRecorded:false}));assert.equal(summarizeSimulatorBaselineHistory(missing).simulatorBaselineUntracked,true);assert.equal(summarizeSimulatorBaselineHistory(missing).simulatorBaselineHistoryPartial,false);
 const partial=baseline();partial[0].versionPresent=false;assert.equal(summarizeSimulatorBaselineHistory(partial).simulatorBaselineHistoryPartial,true);
 const mismatch=baseline();mismatch[0].nameMatches=false;assert.equal(summarizeSimulatorBaselineHistory(mismatch).simulatorBaselineNameMismatch,true);assert.equal(summarizeSimulatorBaselineHistory(mismatch).simulatorBaselineNamesMatch,false);
 const noStatements=baseline();noStatements[1].statementsRecorded=false;assert.equal(summarizeSimulatorBaselineHistory(noStatements).simulatorBaselineStatementsRecorded,false);
 const f=fixture({historyResponse:()=>Response.json([{history:history(true)}]),baselineResponse:()=>Response.json([{baseline:missing}])});const result=await inspectAccountProvider(f.options);assert.equal(result.simulatorBaselineHistoryChecked,true);assert.equal(result.simulatorBaselineUntracked,true);assert.equal(result.databaseWrites,false);assert.equal(result.readyForMutation,false);
 assert.doesNotMatch(ACCOUNT_SIMULATOR_BASELINE_HISTORY_SQL,/select\s+(?:actual\.)?statements\b/i);
});
