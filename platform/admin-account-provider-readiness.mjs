import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {accountFunctionPackageContract} from './admin-account-deployment-package.mjs';
const PROJECT='vnckoocsookbaqalybje',FUNCTION='hb-admin-accounts';
const REPOSITORY='HephzibahBehulahHQ/AdigunControl';
// Official Management API /database/query/read-only: SELECT metadata only, executed
// as supabase_read_only_user. This endpoint is Beta; no generic write-query fallback.
export const ACCOUNT_PROVIDER_INVENTORY_SQL=`with expected_tables(label,name) as (values
 ('product_accounts','adigun_simulator_private.product_accounts'),
 ('verified_sessions','adigun_simulator_private.verified_sessions'),
 ('admin_operations','public.hb_admin_operations')),
 expected_functions(label,signature,admin_only) as (values
 ('native_private_guard','adigun_simulator_private.has_verified_session()',false),
 ('native_public_guard','public.adigun_simulator_has_verified_product_session()',false),
 ('admin_capabilities','public.hb_admin_simulator_capabilities()',true),
 ('admin_account','public.hb_admin_simulator_account(uuid)',true),
 ('admin_accounts','public.hb_admin_simulator_accounts(integer,integer,uuid)',true),
 ('admin_sessions','public.hb_admin_simulator_sessions(uuid)',true),
 ('admin_revoke','public.hb_admin_simulator_revoke(uuid,uuid,text,uuid,text,text,text)',true)),
 expected_columns(label,name) as (values ('product_id','product_id'),('target_session_id','target_session_id'),('affected_sessions','affected_sessions')),
 expected_policies(label,table_name,policy_name) as (values
 ('cloud_projects','adigun_simulator_cloud_projects','adigun_simulator_verified_cloud_project_session'),
 ('cloud_revisions','adigun_simulator_cloud_revisions','adigun_simulator_verified_cloud_revision_session'))
 select pg_catalog.jsonb_build_object(
 'tables',(select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('label',expected.label,'present',actual.oid is not null,'rowLevelSecurity',coalesce(actual.relrowsecurity,false)) order by expected.label)
  from expected_tables expected left join pg_catalog.pg_class actual on actual.oid=pg_catalog.to_regclass(expected.name)),
 'functions',(select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('label',expected.label,'adminOnly',expected.admin_only,'present',actual.oid is not null,
  'serviceRoleExecute',case when actual.oid is not null then pg_catalog.has_function_privilege('service_role',actual.oid,'EXECUTE') else false end,
  'anonExecute',case when actual.oid is not null then pg_catalog.has_function_privilege('anon',actual.oid,'EXECUTE') else false end,
  'authenticatedExecute',case when actual.oid is not null then pg_catalog.has_function_privilege('authenticated',actual.oid,'EXECUTE') else false end,
  'definitionHash',case when actual.oid is not null then pg_catalog.md5(pg_catalog.pg_get_functiondef(actual.oid)) else null end) order by expected.label)
  from expected_functions expected left join pg_catalog.pg_proc actual on actual.oid=pg_catalog.to_regprocedure(expected.signature)),
 'auditColumns',(select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('label',expected.label,'present',exists(select 1 from pg_catalog.pg_attribute actual where actual.attrelid=pg_catalog.to_regclass('public.hb_admin_operations') and actual.attname=expected.name and actual.attnum>0 and not actual.attisdropped)) order by expected.label) from expected_columns expected),
 'policyMarkers',(select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('label',expected.label,'present',actual.policyname is not null,'restrictive',coalesce(actual.permissive='RESTRICTIVE',false),'sessionGuardReferenced',coalesce(actual.qual like '%has_verified_session%' and actual.with_check like '%has_verified_session%',false)) order by expected.label)
  from expected_policies expected left join pg_catalog.pg_policies actual on actual.schemaname='public' and actual.tablename=expected.table_name and actual.policyname=expected.policy_name)
 ) as inventory`;
// Migration framework metadata only. No stored statements/source text is selected.
export const ACCOUNT_MIGRATION_HISTORY_SQL=`select pg_catalog.jsonb_build_object(
 'present',pg_catalog.to_regclass('supabase_migrations.schema_migrations') is not null,
 'ordinaryTable',exists(select 1 from pg_catalog.pg_class relation where relation.oid=pg_catalog.to_regclass('supabase_migrations.schema_migrations') and relation.relkind='r'),
 'versionTextNotNull',exists(select 1 from pg_catalog.pg_attribute column_info where column_info.attrelid=pg_catalog.to_regclass('supabase_migrations.schema_migrations') and column_info.attname='version' and column_info.atttypid=pg_catalog.to_regtype('text') and column_info.attnotnull and not column_info.attisdropped),
 'statementsTextArray',exists(select 1 from pg_catalog.pg_attribute column_info where column_info.attrelid=pg_catalog.to_regclass('supabase_migrations.schema_migrations') and column_info.attname='statements' and column_info.atttypid=pg_catalog.to_regtype('text[]') and not column_info.attisdropped),
 'nameText',exists(select 1 from pg_catalog.pg_attribute column_info where column_info.attrelid=pg_catalog.to_regclass('supabase_migrations.schema_migrations') and column_info.attname='name' and column_info.atttypid=pg_catalog.to_regtype('text') and not column_info.attisdropped),
 'versionPrimaryKey',exists(select 1 from pg_catalog.pg_constraint key_info join pg_catalog.pg_attribute column_info on column_info.attrelid=key_info.conrelid and column_info.attname='version' where key_info.conrelid=pg_catalog.to_regclass('supabase_migrations.schema_migrations') and key_info.contype='p' and key_info.conkey=array[column_info.attnum]),
 'unsupportedRequiredColumns',exists(select 1 from pg_catalog.pg_attribute column_info where column_info.attrelid=pg_catalog.to_regclass('supabase_migrations.schema_migrations') and column_info.attnum>0 and not column_info.attisdropped and column_info.attnotnull and not column_info.atthasdef and column_info.attgenerated='' and column_info.attidentity='' and column_info.attname not in ('version','statements','name'))
 ) as history`;
export const ACCOUNT_MIGRATION_TARGET_SQL="select exists(select 1 from supabase_migrations.schema_migrations where version='20261206180000') as target_version_present";
export const ACCOUNT_SIMULATOR_BASELINE_HISTORY_SQL=`with expected(label,version,name) as (values
 ('cloud_storage','20261112221500','opt_in_cloud_projects'),
 ('product_membership','20261122165339','adigun_simulator_product_accounts'),
 ('verified_cloud_policy','20261122165900','adigun_simulator_require_verified_cloud_session'))
 select pg_catalog.jsonb_agg(pg_catalog.jsonb_build_object('label',expected.label,
 'versionPresent',actual.version is not null,'nameMatches',coalesce(actual.name=expected.name,false),
 'statementsRecorded',coalesce(pg_catalog.cardinality(actual.statements)>0,false)) order by expected.label) as baseline
 from expected left join supabase_migrations.schema_migrations actual on actual.version=expected.version`;
export function summarizeSimulatorBaselineHistory(rows){
 if(!validRows(rows,['cloud_storage','product_membership','verified_cloud_policy'],['versionPresent','nameMatches','statementsRecorded']))throw Error('READ_ONLY_SIMULATOR_HISTORY_UNCONFIRMED');
 const any=rows.some(row=>row.versionPresent),all=rows.every(row=>row.versionPresent);
 return {simulatorBaselineHistoryChecked:true,simulatorBaselineVersionsPresent:all,simulatorBaselineNamesMatch:all&&rows.every(row=>row.nameMatches),simulatorBaselineStatementsRecorded:all&&rows.every(row=>row.statementsRecorded),simulatorBaselineUntracked:!all,simulatorBaselineHistoryPartial:any&&!all,simulatorBaselineNameMismatch:rows.some(row=>row.versionPresent&&!row.nameMatches)};
}
export function summarizeMigrationHistory(history){
 const fields=['present','ordinaryTable','versionTextNotNull','statementsTextArray','nameText','versionPrimaryKey','unsupportedRequiredColumns'];
 if(!history||fields.some(field=>typeof history[field]!=='boolean'))throw Error('READ_ONLY_MIGRATION_HISTORY_UNCONFIRMED');
 const shape=history.present&&history.ordinaryTable&&history.versionTextNotNull&&history.statementsTextArray&&history.nameText&&history.versionPrimaryKey&&!history.unsupportedRequiredColumns;
 return {migrationHistoryMetadataObserved:true,migrationHistoryPresent:history.present,migrationHistoryShapeCompatible:shape};
}
const initial=()=>({readOnly:true,credentialAvailable:false,providerRequests:0,functionMetadataObserved:false,functionAuthSettingKnown:false,functionImportMapSettingKnown:false,functionSourceIdentityObserved:false,offlinePackageCompatible:false,schemaMetadataObserved:false,nativeMembershipTablesObserved:false,nativeSessionGuardsObserved:false,nativeCloudPolicyMarkersObserved:false,adapterRpcInventoryComplete:false,adapterRpcInventoryAbsent:false,adapterRpcInventoryPartial:false,adapterPrivilegeBoundaryObserved:false,productAuditColumnsObserved:false,productAuditColumnsAbsent:false,productAuditColumnsPartial:false,legacyAuditTableObserved:false,migrationHistoryMetadataObserved:false,migrationHistoryPresent:false,migrationHistoryShapeCompatible:false,migrationTargetVersionChecked:false,migrationTargetVersionPresent:false,simulatorBaselineHistoryChecked:false,simulatorBaselineVersionsPresent:false,simulatorBaselineNamesMatch:false,simulatorBaselineStatementsRecorded:false,simulatorBaselineUntracked:false,simulatorBaselineHistoryPartial:false,simulatorBaselineNameMismatch:false,userRecordsRead:false,secretValuesRead:false,databaseWrites:false,functionsDeployed:false,rawMetadataPublished:false,privateEvidenceRetention:'Ephemeral private runner directory only; re-fetch before any later deployment.',providerApiContract:'Supabase Management API dedicated read-only SQL endpoint (Beta)',readyForMutation:false});
async function boundedJson(response){
 if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))throw Error('READ_ONLY_PROVIDER_METADATA_UNAVAILABLE');
 const reader=response.body?.getReader();if(!reader)throw Error('READ_ONLY_PROVIDER_METADATA_UNAVAILABLE');
 const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256*1024)throw Error();chunks.push(value);}}
 catch{try{await reader.cancel();}catch{}throw Error('READ_ONLY_PROVIDER_METADATA_UNAVAILABLE');}
 const bytes=new Uint8Array(size);let offset=0;for(const value of chunks){bytes.set(value,offset);offset+=value.byteLength;}
 try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw Error('READ_ONLY_PROVIDER_METADATA_UNAVAILABLE');}
}
function validRows(rows,labels,fields){
 return Array.isArray(rows)&&rows.length===labels.length&&labels.every(label=>rows.filter(row=>row?.label===label).length===1)&&rows.every(row=>fields.every(field=>typeof row[field]==='boolean'));
}
export function summarizeAccountProviderInventory(inventory){
 const tableNames=['product_accounts','verified_sessions','admin_operations'],functionNames=['native_private_guard','native_public_guard','admin_capabilities','admin_account','admin_accounts','admin_sessions','admin_revoke'];
 if(!inventory||!validRows(inventory.tables,tableNames,['present','rowLevelSecurity'])||!validRows(inventory.functions,functionNames,['present','adminOnly','serviceRoleExecute','anonExecute','authenticatedExecute'])||!validRows(inventory.auditColumns,['product_id','target_session_id','affected_sessions'],['present'])||!validRows(inventory.policyMarkers,['cloud_projects','cloud_revisions'],['present','restrictive','sessionGuardReferenced']))throw Error('READ_ONLY_SCHEMA_RESPONSE_UNCONFIRMED');
 const expectedAdmin=new Set(functionNames.filter(name=>name.startsWith('admin_')));
 if(inventory.functions.some(row=>row.adminOnly!==expectedAdmin.has(row.label)||row.present&&(typeof row.definitionHash!=='string'||!/^[a-f0-9]{32}$/.test(row.definitionHash))))throw Error('READ_ONLY_SCHEMA_RESPONSE_UNCONFIRMED');
 const functions=inventory.functions,admin=functions.filter(row=>row.adminOnly);
 return {schemaMetadataObserved:true,nativeMembershipTablesObserved:inventory.tables.filter(row=>row.label!=='admin_operations').every(row=>row.present&&row.rowLevelSecurity),nativeSessionGuardsObserved:functions.filter(row=>!row.adminOnly).every(row=>row.present),nativeCloudPolicyMarkersObserved:inventory.policyMarkers.every(row=>row.present&&row.restrictive&&row.sessionGuardReferenced),adapterRpcInventoryComplete:admin.every(row=>row.present),adapterRpcInventoryAbsent:admin.every(row=>!row.present),adapterRpcInventoryPartial:admin.some(row=>row.present)&&admin.some(row=>!row.present),adapterPrivilegeBoundaryObserved:admin.every(row=>row.present&&row.serviceRoleExecute&&!row.anonExecute&&!row.authenticatedExecute),productAuditColumnsObserved:inventory.tables.find(row=>row.label==='admin_operations').rowLevelSecurity&&inventory.auditColumns.every(row=>row.present),productAuditColumnsAbsent:inventory.auditColumns.every(row=>!row.present),productAuditColumnsPartial:inventory.auditColumns.some(row=>row.present)&&inventory.auditColumns.some(row=>!row.present),legacyAuditTableObserved:inventory.tables.find(row=>row.label==='admin_operations').present&&inventory.tables.find(row=>row.label==='admin_operations').rowLevelSecurity};
}
export async function inspectAccountProvider({token,projectRef=PROJECT,functionSlug=FUNCTION,fetcher=fetch,persistEvidence=async()=>{}}={}){
 const receipt=initial();
 if(projectRef!==PROJECT||functionSlug!==FUNCTION)throw Error('ACCOUNT_PROVIDER_TARGET_REJECTED');
 if(typeof token!=='string'||!token.trim())return {...receipt,error:'SUPABASE_MANAGEMENT_CREDENTIAL_UNAVAILABLE'};
 receipt.credentialAvailable=true;
 const headers={authorization:'Bearer '+token,accept:'application/json'};
 let stage='FUNCTION_METADATA_UNAVAILABLE';
 try{
  receipt.providerRequests++;
  const metadata=await boundedJson(await fetcher('https://api.supabase.com/v1/projects/'+PROJECT+'/functions/'+FUNCTION,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(20000)}));
  if(metadata?.slug!==FUNCTION||typeof metadata.id!=='string'||!metadata.id||!Number.isInteger(metadata.version)||metadata.version<1)throw Error();
  await persistEvidence('function-metadata.json',metadata);
  receipt.functionMetadataObserved=true;receipt.functionAuthSettingKnown=typeof metadata.verify_jwt==='boolean';receipt.functionImportMapSettingKnown=typeof metadata.import_map==='boolean';
  receipt.functionSourceIdentityObserved=typeof metadata.ezbr_sha256==='string'&&/^[a-f0-9]{64}$/.test(metadata.ezbr_sha256);
  try{accountFunctionPackageContract({target:'production',metadata});receipt.offlinePackageCompatible=true;}catch{}
  stage='SCHEMA_METADATA_UNAVAILABLE';receipt.providerRequests++;
  const records=await boundedJson(await fetcher('https://api.supabase.com/v1/projects/'+PROJECT+'/database/query/read-only',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({query:ACCOUNT_PROVIDER_INVENTORY_SQL,disable_statement_timeout:false}),redirect:'error',signal:AbortSignal.timeout(30000)}));
  if(!Array.isArray(records)||records.length!==1)throw Error();
  const inventory=records[0]?.inventory;const summary=summarizeAccountProviderInventory(inventory);
  await persistEvidence('schema-metadata.json',inventory);Object.assign(receipt,summary);
  stage='MIGRATION_HISTORY_METADATA_UNAVAILABLE';receipt.providerRequests++;
  const historyRecords=await boundedJson(await fetcher('https://api.supabase.com/v1/projects/'+PROJECT+'/database/query/read-only',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({query:ACCOUNT_MIGRATION_HISTORY_SQL,disable_statement_timeout:false}),redirect:'error',signal:AbortSignal.timeout(30000)}));
  if(!Array.isArray(historyRecords)||historyRecords.length!==1)throw Error();
  const history=historyRecords[0]?.history;Object.assign(receipt,summarizeMigrationHistory(history));await persistEvidence('migration-history-metadata.json',history);
  if(receipt.migrationHistoryShapeCompatible){
   stage='MIGRATION_TARGET_VERSION_UNAVAILABLE';receipt.providerRequests++;
   const targetRecords=await boundedJson(await fetcher('https://api.supabase.com/v1/projects/'+PROJECT+'/database/query/read-only',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({query:ACCOUNT_MIGRATION_TARGET_SQL,disable_statement_timeout:false}),redirect:'error',signal:AbortSignal.timeout(30000)}));
   if(!Array.isArray(targetRecords)||targetRecords.length!==1||typeof targetRecords[0]?.target_version_present!=='boolean')throw Error();
   receipt.migrationTargetVersionChecked=true;receipt.migrationTargetVersionPresent=targetRecords[0].target_version_present;
   await persistEvidence('migration-target-metadata.json',{targetVersionPresent:receipt.migrationTargetVersionPresent});
   stage='SIMULATOR_BASELINE_HISTORY_UNAVAILABLE';receipt.providerRequests++;
   const baselineRecords=await boundedJson(await fetcher('https://api.supabase.com/v1/projects/'+PROJECT+'/database/query/read-only',{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify({query:ACCOUNT_SIMULATOR_BASELINE_HISTORY_SQL,disable_statement_timeout:false}),redirect:'error',signal:AbortSignal.timeout(30000)}));
   if(!Array.isArray(baselineRecords)||baselineRecords.length!==1)throw Error();
   const baseline=baselineRecords[0]?.baseline;Object.assign(receipt,summarizeSimulatorBaselineHistory(baseline));await persistEvidence('simulator-baseline-history-metadata.json',baseline);
  }
  return receipt;
 }catch{return {...receipt,error:stage};}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  if(process.argv.length!==2||process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_REPOSITORY!==REPOSITORY||!/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA||'')||process.env.ADMIN_ACCOUNT_INSPECTION_CONFIRMATION!=='INSPECT ACCOUNT PROVIDER'||!path.isAbsolute(process.env.RUNNER_TEMP||''))throw Error();
  const directory=await fs.mkdtemp(path.join(process.env.RUNNER_TEMP,'private-account-provider-'));await fs.chmod(directory,0o700);
  const receipt=await inspectAccountProvider({token:process.env.SUPABASE_ACCESS_TOKEN,persistEvidence:async(name,value)=>{await fs.writeFile(path.join(directory,name),JSON.stringify(value),{mode:0o600,flag:'wx'});}});
  console.log(JSON.stringify(receipt,null,2));if(receipt.error)process.exitCode=1;
 }catch{console.error(JSON.stringify({...initial(),error:'ACCOUNT_PROVIDER_INSPECTION_CONTEXT_REJECTED'}));process.exitCode=1;}
}
