import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {inspectAccountProvider} from './admin-account-provider-readiness.mjs';
import {prepareAccountFunctionPackage} from './admin-account-deployment-package.mjs';
import {installerGate,installationTransaction,VENDOR_HISTORY_FINGERPRINT_SQL} from './admin-provider-install-sql.mjs';
import {existingApiCredentials,syntheticSessionAcceptance,SYNTHETIC_CLEANUP_VISIBILITY_SQL} from './admin-provider-hosted-acceptance.mjs';
import {CANONICAL_MIGRATION_SHA256} from './admin-provider-private-handoff.mjs';
import {adminReleaseEvidence} from './admin-preview-release.mjs';
const PROJECT='vnckoocsookbaqalybje',FUNCTION='hb-admin-accounts',REPO='HephzibahBehulahHQ/AdigunControl';
const fail=code=>{throw Object.assign(Error(code),{safeProviderInstallCode:code});};
const requireGate=(value,code)=>{if(!value)fail(code);};
const sqlStates=new Set(['42501','42601','42703','42P01','42883','42804','42710','23505','23514','55000','55P03','57014','25P02','25006','0A000','P0001','XX000','P9601','P9602']);
export function boundedProviderDiagnostic(status,body){
 let data;try{data=JSON.parse(body);}catch{}
 const text=[data?.message,data?.msg,data?.error?.message,typeof data?.error==='string'?data.error:null,!data&&typeof body==='string'?body:null].filter(value=>typeof value==='string').join(' ').slice(0,32768);
 const candidate=[data?.code,data?.error?.code,...Array.from(text.matchAll(/\b(?:ERROR|SQLSTATE)\s*[:=]\s*([0-9A-Z]{5})(?=[:\s])/gi),match=>match[1])].find(value=>typeof value==='string'&&sqlStates.has(value.toUpperCase()));
 const sqlState=candidate?.toUpperCase()||null;
 const cases=[['relation_owner_permission',/must be owner of (?:table|relation)/i],['schema_owner_permission',/must be owner of schema/i],['schema_permission_denied',/permission denied for schema/i],['table_permission_denied',/permission denied for (?:table|relation)/i],['function_permission_denied',/permission denied for function/i],['metadata_guard_changed',/native guard changed|manual baseline history changed|audit baseline missing|partial audit schema|adapter already present/i]];
 const classification=cases.find(([,pattern])=>pattern.test(text))?.[0]||({'42501':'permission_denied','42601':'syntax_error','42703':'undefined_column','42P01':'undefined_table','42883':'undefined_function','42804':'datatype_mismatch','23505':'unique_constraint','23514':'check_constraint','55P03':'lock_unavailable','57014':'query_cancelled','25006':'read_only_transaction'})[sqlState]||'provider_request_unconfirmed';
 return {providerHttpStatus:Number.isInteger(status)&&status>=100&&status<=599?status:null,providerSqlState:sqlState,providerFailureClass:classification};
}
async function responseBytes(response,limit=256*1024){
 requireGate(response.ok,'PROVIDER_REQUEST_UNCONFIRMED');if(!response.body)return Buffer.alloc(0);const reader=response.body.getReader();let size=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;requireGate(size<=limit,'PROVIDER_RESPONSE_LIMIT');chunks.push(value);}return Buffer.concat(chunks);}catch{try{await reader.cancel();}catch{}fail('PROVIDER_REQUEST_UNCONFIRMED');}
}
export function installerClients({token,fetcher=fetch}){
 requireGate(typeof token==='string'&&token.trim(),'PROVIDER_CREDENTIAL_UNAVAILABLE');
 const management=async(endpoint,{method='GET',body,binary=false}={})=>{
  const allowed=method==='GET'&&['/functions/'+FUNCTION,'/functions/'+FUNCTION+'/body','/api-keys','/jit-access','/database/jit'].includes(endpoint)||method==='POST'&&['/database/query','/database/query/read-only'].includes(endpoint);
  requireGate(allowed,'PROVIDER_ENDPOINT_REJECTED');
  const response=await fetcher('https://api.supabase.com/v1/projects/'+PROJECT+endpoint,{method,headers:{authorization:'Bearer '+token,accept:'application/json',...(body?{'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(90000)});
  if(!response.ok){
   let body='';try{body=(await responseBytes(new Response(response.body,{status:200}),32768)).toString('utf8');}catch{}
   const error=Object.assign(Error('PROVIDER_REQUEST_UNCONFIRMED'),{safeProviderInstallCode:'PROVIDER_REQUEST_UNCONFIRMED',providerDiagnostic:boundedProviderDiagnostic(response.status,body)});throw error;
  }
  const bytes=await responseBytes(response,binary?8*1024*1024:256*1024);if(binary)return bytes;if(!bytes.length)return null;try{return JSON.parse(bytes.toString('utf8'));}catch{fail('PROVIDER_RESPONSE_UNCONFIRMED');}
 };
 const project=async(endpoint,{method='GET',body,key,jwt,headers={}}={})=>{
  requireGate(typeof key==='string'&&key&&['GET','POST','DELETE'].includes(method)&&(/^\/auth\/v1\/(?:admin\/users(?:\/[a-f0-9-]{36})?|token\?grant_type=password|user)$/.test(endpoint)||/^\/rest\/v1\/(?:rpc\/(?:hb_admin_simulator_capabilities|hb_admin_simulator_revoke|adigun_simulator_has_verified_product_session)|adigun_simulator_cloud_projects|hb_admin_operations\?id=eq\.[a-f0-9-]{36}&select=id,status,affected_sessions)$/.test(endpoint)),'PROJECT_ENDPOINT_REJECTED');
  const response=await fetcher('https://'+PROJECT+'.supabase.co'+endpoint,{method,headers:{apikey:key,...(jwt?{authorization:'Bearer '+jwt}:{}),'content-type':'application/json',...headers},body:body?JSON.stringify(body):undefined,redirect:'error',signal:AbortSignal.timeout(30000)});
  if(!response.ok){let providerCode;try{const bytes=await responseBytes(new Response(response.body,{status:200}),16384);const data=JSON.parse(bytes.toString('utf8'));if(['42501','23505'].includes(data.code))providerCode=data.code;}catch{}const error=Error('SYNTHETIC_PROVIDER_REQUEST_UNCONFIRMED');error.providerCode=providerCode;error.providerStatus=response.status;throw error;}
  const bytes=await responseBytes(response);if(!bytes.length)return null;try{return JSON.parse(bytes.toString('utf8'));}catch{fail('PROJECT_RESPONSE_UNCONFIRMED');}
 };
 return {management,project};
}
async function currentMain({sha,githubToken,fetcher}){
 requireGate(/^[a-f0-9]{40}$/.test(sha||'')&&typeof githubToken==='string'&&githubToken,'CURRENT_MAIN_UNCONFIRMED');
 const response=await fetcher('https://api.github.com/repos/'+REPO+'/branches/main',{method:'GET',headers:{authorization:'Bearer '+githubToken,accept:'application/vnd.github+json','user-agent':'AdigunControl-Provider-Installer'},redirect:'error',signal:AbortSignal.timeout(15000)});const body=JSON.parse((await responseBytes(response)).toString('utf8'));requireGate(body.commit?.sha===sha,'CURRENT_MAIN_UNCONFIRMED');
}
export async function verifySyntheticCleanupVisibility(management){
 const rows=await management('/database/query',{method:'POST',body:{query:SYNTHETIC_CLEANUP_VISIBILITY_SQL,read_only:false,disable_statement_timeout:false}});
 requireGate(Array.isArray(rows)&&rows.length===1&&rows[0].cleanup_visible===true,'SYNTHETIC_CLEANUP_VISIBILITY_UNCONFIRMED');
}
export const PROVIDER_TRANSACTION_MODE_SQL="select pg_catalog.current_setting('transaction_read_only')='on' as transaction_read_only,pg_catalog.current_setting('default_transaction_read_only')='on' as default_transaction_read_only,pg_catalog.pg_is_in_recovery() as in_recovery";
const readonlyMarker="exists(select 1 from pg_catalog.unnest(setting.setconfig) configured(value) where configured.value in ('default_transaction_read_only=on','default_transaction_read_only=true','default_transaction_read_only=1'))";
export const PROVIDER_READONLY_CAUSE_SQL="select pg_catalog.ceil(pg_catalog.pg_database_size(pg_catalog.current_database())/1048576.0)::bigint as database_size_mib,(select source from pg_catalog.pg_settings where name='default_transaction_read_only') as setting_source,"+
 "exists(select 1 from pg_catalog.pg_db_role_setting setting where setting.setdatabase=(select oid from pg_catalog.pg_database where datname=pg_catalog.current_database()) and setting.setrole=0 and "+readonlyMarker+") as database_readonly_setting,"+
 "exists(select 1 from pg_catalog.pg_db_role_setting setting where setting.setdatabase=0 and setting.setrole=(select oid from pg_catalog.pg_roles where rolname=current_user) and "+readonlyMarker+") as role_readonly_setting,"+
 "exists(select 1 from pg_catalog.pg_db_role_setting setting where setting.setdatabase=(select oid from pg_catalog.pg_database where datname=pg_catalog.current_database()) and setting.setrole=(select oid from pg_catalog.pg_roles where rolname=current_user) and "+readonlyMarker+") as database_role_readonly_setting";
export async function readOnlyCauseMetadata(management){
 const result={providerReadOnlyCauseObserved:false,providerDatabaseSizeMiB:null,providerReadOnlySettingSource:'unknown',providerDatabaseReadOnlySetting:null,providerRoleReadOnlySetting:null,providerDatabaseRoleReadOnlySetting:null};
 try{
  const rows=await management('/database/query',{method:'POST',body:{query:PROVIDER_READONLY_CAUSE_SQL,read_only:false,disable_statement_timeout:false}});if(!Array.isArray(rows)||rows.length!==1||!rows[0]||typeof rows[0]!=='object')return result;const row=rows[0];result.providerReadOnlyCauseObserved=true;
  const size=typeof row.database_size_mib==='string'&&/^\d{1,12}$/.test(row.database_size_mib)?Number(row.database_size_mib):row.database_size_mib;if(Number.isSafeInteger(size)&&size>=0&&size<=1e9)result.providerDatabaseSizeMiB=size;
  const sources=['default','dynamic default','environment variable','configuration file','command line','global','database','user','database user','client','override','interactive','test','session'];if(sources.includes(row.setting_source))result.providerReadOnlySettingSource=row.setting_source;
  for(const [field,key]of [['providerDatabaseReadOnlySetting','database_readonly_setting'],['providerRoleReadOnlySetting','role_readonly_setting'],['providerDatabaseRoleReadOnlySetting','database_role_readonly_setting']])if(typeof row[key]==='boolean')result[field]=row[key];return result;
 }catch{return result;}
}
export const PROVIDER_READWRITE_PROBE_SQL="begin read write;select pg_catalog.current_setting('transaction_read_only')='off' as transaction_read_write,not pg_catalog.pg_is_in_recovery() as primary_not_recovery,pg_catalog.has_schema_privilege(current_user,'public','CREATE') as schema_create,pg_catalog.has_schema_privilege(current_user,'adigun_simulator_private','USAGE') as native_schema_usage,exists(select 1 from pg_catalog.pg_class relation where relation.oid=pg_catalog.to_regclass('public.hb_admin_operations') and pg_catalog.pg_has_role(current_user,relation.relowner,'USAGE')) as audit_owner_capable,current_user='supabase_read_only_user' as is_supabase_read_only_role;rollback;";
export async function readWriteProbeMetadata(management){
 const result={providerReadWriteProbeObserved:false,providerExplicitReadWriteIntentObserved:null,providerWriterSchemaCreate:null,providerWriterNativeSchemaUsage:null,providerWriterAuditOwner:null,providerIsRestrictedReadOnlyRole:null,providerReadWriteProbeHttpStatus:null,providerReadWriteProbeSqlState:null};
 try{
  const rows=await management('/database/query',{method:'POST',body:{query:PROVIDER_READWRITE_PROBE_SQL,read_only:false,disable_statement_timeout:false}});
  const fields=['transaction_read_write','primary_not_recovery','schema_create','native_schema_usage','audit_owner_capable','is_supabase_read_only_role'];
  if(!Array.isArray(rows)||rows.length!==1||!rows[0]||fields.some(key=>typeof rows[0][key]!=='boolean'))return result;
  const row=rows[0];return {...result,providerReadWriteProbeObserved:true,providerExplicitReadWriteIntentObserved:row.transaction_read_write&&row.primary_not_recovery,providerWriterSchemaCreate:row.schema_create,providerWriterNativeSchemaUsage:row.native_schema_usage,providerWriterAuditOwner:row.audit_owner_capable,providerIsRestrictedReadOnlyRole:row.is_supabase_read_only_role};
 }catch(error){const diagnostic=error.providerDiagnostic;if(Number.isInteger(diagnostic?.providerHttpStatus)&&diagnostic.providerHttpStatus>=100&&diagnostic.providerHttpStatus<=599)result.providerReadWriteProbeHttpStatus=diagnostic.providerHttpStatus;if(sqlStates.has(diagnostic?.providerSqlState))result.providerReadWriteProbeSqlState=diagnostic.providerSqlState;return result;}
}
export const PROVIDER_DO_CAPABILITY_PROBE_SQL="do $fixed_writer_probe$ begin if pg_catalog.current_setting('transaction_read_only')='off' and not pg_catalog.pg_is_in_recovery() and current_user<>'supabase_read_only_user' and pg_catalog.has_schema_privilege(current_user,'public','CREATE') and pg_catalog.has_schema_privilege(current_user,'adigun_simulator_private','USAGE') and exists(select 1 from pg_catalog.pg_class relation where relation.oid=pg_catalog.to_regclass('public.hb_admin_operations') and pg_catalog.pg_has_role(current_user,relation.relowner,'USAGE')) then raise exception using errcode='P9601',message='Fixed metadata capability marker';else raise exception using errcode='P9602',message='Fixed metadata capability marker';end if;end $fixed_writer_probe$;";
export async function doCapabilityProbeMetadata(management){
 const result={providerDoProbeObserved:false,providerDoWriterCapable:null,providerDoProbeHttpStatus:null,providerDoProbeSqlState:null};
 try{await management('/database/query',{method:'POST',body:{query:PROVIDER_DO_CAPABILITY_PROBE_SQL,read_only:false,disable_statement_timeout:false}});}
 catch(error){const diagnostic=error.providerDiagnostic,code=diagnostic?.providerSqlState;if(sqlStates.has(code))result.providerDoProbeSqlState=code;if(Number.isInteger(diagnostic?.providerHttpStatus)&&diagnostic.providerHttpStatus>=100&&diagnostic.providerHttpStatus<=599)result.providerDoProbeHttpStatus=diagnostic.providerHttpStatus;if(code==='P9601'||code==='P9602'){result.providerDoProbeObserved=true;result.providerDoWriterCapable=code==='P9601';}}return result;
}
export async function existingJitMetadata(management,now=Date.now()){
 const result={providerJitConfigurationObserved:false,providerJitEnabled:null,providerJitApplied:null,providerJitOwnMappingObserved:false,providerJitPostgresMappingPresent:null,providerJitPostgresMappingUnexpired:null,providerJitPostgresBranchesOnly:null};
 try{
  const config=await management('/jit-access');if(!config||!['enabled','disabled','unavailable'].includes(config.state))return result;result.providerJitConfigurationObserved=true;result.providerJitEnabled=config.state==='enabled';if(typeof config.appliedSuccessfully==='boolean')result.providerJitApplied=config.appliedSuccessfully;
  if(result.providerJitEnabled!==true||result.providerJitApplied!==true)return result;
  try{const mapping=await management('/database/jit');if(!Array.isArray(mapping?.user_roles))return result;const postgres=mapping.user_roles.filter(row=>row?.role==='postgres');if(postgres.length>1)return result;result.providerJitOwnMappingObserved=true;result.providerJitPostgresMappingPresent=postgres.length===1;if(!postgres.length){result.providerJitPostgresMappingUnexpired=false;return result;}const row=postgres[0];if(typeof row.expires_at==='number'&&Number.isFinite(row.expires_at))result.providerJitPostgresMappingUnexpired=row.expires_at>now/1000;if(typeof row.branches_only==='boolean')result.providerJitPostgresBranchesOnly=row.branches_only;}
  catch(error){if(error.providerDiagnostic?.providerHttpStatus===406){result.providerJitOwnMappingObserved=true;result.providerJitPostgresMappingPresent=false;result.providerJitPostgresMappingUnexpired=false;}}
 }catch{}return result;
}
export async function verifyProviderTransactionMode(management){
 const rows=await management('/database/query',{method:'POST',body:{query:PROVIDER_TRANSACTION_MODE_SQL,read_only:false,disable_statement_timeout:false}});
 requireGate(Array.isArray(rows)&&rows.length===1&&['transaction_read_only','default_transaction_read_only','in_recovery'].every(key=>typeof rows[0][key]==='boolean'),'PROVIDER_TRANSACTION_MODE_UNCONFIRMED');
 const mode={providerTransactionReadOnly:rows[0].transaction_read_only,providerDefaultReadOnly:rows[0].default_transaction_read_only,providerInRecovery:rows[0].in_recovery};
 if(Object.values(mode).some(Boolean)){Object.assign(mode,await readOnlyCauseMetadata(management));if(mode.providerInRecovery===false&&mode.providerReadOnlySettingSource==='user'&&mode.providerRoleReadOnlySetting===true&&mode.providerDatabaseReadOnlySetting===false&&mode.providerDatabaseRoleReadOnlySetting===false&&Number.isSafeInteger(mode.providerDatabaseSizeMiB)&&mode.providerDatabaseSizeMiB>0&&mode.providerDatabaseSizeMiB<=64)Object.assign(mode,await readWriteProbeMetadata(management));Object.assign(mode,await doCapabilityProbeMetadata(management),await existingJitMetadata(management));const error=Object.assign(Error('PROVIDER_READ_ONLY_OR_RECOVERY'),{safeProviderInstallCode:'PROVIDER_READ_ONLY_OR_RECOVERY',providerMode:mode});throw error;}return mode;
}
async function capture({token,fetcher,directory}){
 const evidence={};await fs.mkdir(directory,{mode:0o700});
 const receipt=await inspectAccountProvider({token,fetcher,persistEvidence:async(name,value)=>{evidence[name]=value;await fs.writeFile(path.join(directory,name),JSON.stringify(value),{mode:0o600,flag:'wx'});}});
 return {receipt,evidence};
}
function authIdentity(metadata){return {...Object.fromEntries(['id','slug','name','verify_jwt','import_map'].map(key=>[key,metadata[key]??null])),import_map_path:metadata.import_map_path||null};}
async function historyFingerprint(management){const rows=await management('/database/query/read-only',{method:'POST',body:{query:VENDOR_HISTORY_FINGERPRINT_SQL,disable_statement_timeout:false}});requireGate(Array.isArray(rows)&&rows.length===1&&/^[a-f0-9]{32}$/.test(rows[0].history_fingerprint||''),'VENDOR_HISTORY_UNCONFIRMED');return rows[0].history_fingerprint;}
export async function executeProviderInstaller({token,githubToken,sha,ref,repository,confirmation,rootDirectory,tempDirectory,supabaseCli,fetcher=fetch,run=adminReleaseEvidence.runPrivate,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 const state={stage:'preflight',providerWrites:false,migrationAttempted:false,migrationAppliedConfirmed:false,functionDeployAttempted:false,functionPublishedConfirmed:false,syntheticSessionTestsPassed:false,syntheticCleanupVerified:false,realUsersTargeted:false,keysGenerated:false,secretsMutated:false,authenticatedOwnerAcceptance:'required'};
 try{
  requireGate(ref==='refs/heads/main'&&repository===REPO&&confirmation==='INSTALL VERIFIED SIMULATOR SIGNOUT'&&[rootDirectory,tempDirectory,supabaseCli].every(value=>typeof value==='string'&&path.isAbsolute(value)),'INSTALL_CONTEXT_REJECTED');
  await currentMain({sha,githubToken,fetcher});
  const {management,project}=installerClients({token,fetcher});
  const privateDirectory=await fs.mkdtemp(path.join(tempDirectory,'private-provider-install-'));await fs.chmod(privateDirectory,0o700);
  const before=await capture({token,fetcher,directory:path.join(privateDirectory,'before')});installerGate(before.receipt);Object.assign(state,await verifyProviderTransactionMode(management));await verifySyntheticCleanupVisibility(management);
  state.stage='preparation';
  const metadata=before.evidence['function-metadata.json'],source=await fs.readFile(path.join(tempDirectory,'private-provider-handoff/canonical-migration.sql'));
  requireGate(createHash('sha256').update(source).digest('hex')===CANONICAL_MIGRATION_SHA256,'PRIVATE_PACKET_HASH_REJECTED');
  const transaction=installationTransaction(source,before.evidence['schema-metadata.json']);
  const history=await historyFingerprint(management),credentials=existingApiCredentials(await management('/api-keys'));
  const backup=await management('/functions/'+FUNCTION+'/body',{binary:true});requireGate(backup.length>0,'FUNCTION_BACKUP_UNCONFIRMED');await fs.writeFile(path.join(privateDirectory,'existing-function.bin'),backup,{mode:0o600,flag:'wx'});
  const tool=JSON.parse(await fs.readFile(path.resolve(supabaseCli,'../../package.json'),'utf8'));requireGate(tool.name==='supabase'&&tool.version==='2.67.1','SUPABASE_TOOL_VERSION_REJECTED');
  const packageDirectory=path.join(privateDirectory,'function-package');await prepareAccountFunctionPackage({directory:packageDirectory,target:'production',metadata,sourceDirectory:path.join(rootDirectory,'platform')});
  await currentMain({sha,githubToken,fetcher});
  requireGate(isDeepStrictEqual(await management('/functions/'+FUNCTION),metadata),'FUNCTION_CHANGED_BEFORE_INSTALL');
  state.stage='migration_apply';state.providerWrites=true;state.migrationAttempted=true;
  await management('/database/query',{method:'POST',body:{query:transaction,read_only:false,disable_statement_timeout:false}});
  state.stage='migration_verification';
  const installed=await capture({token,fetcher,directory:path.join(privateDirectory,'installed')});
  requireGate(installed.receipt.nativeMembershipTablesObserved&&installed.receipt.nativeSessionGuardsObserved&&installed.receipt.nativeCloudPolicyMarkersObserved&&installed.receipt.adapterRpcInventoryComplete&&installed.receipt.adapterPrivilegeBoundaryObserved&&installed.receipt.productAuditColumnsObserved&&!installed.receipt.migrationTargetVersionPresent&&installed.receipt.simulatorBaselineUntracked&&!installed.receipt.simulatorBaselineHistoryPartial,'INSTALLED_SCHEMA_UNCONFIRMED');
  requireGate(await historyFingerprint(management)===history,'VENDOR_HISTORY_CHANGED');
  requireGate(isDeepStrictEqual(installed.evidence['schema-metadata.json'].functions.filter(row=>!row.adminOnly),before.evidence['schema-metadata.json'].functions.filter(row=>!row.adminOnly)),'NATIVE_GUARD_CHANGED');state.migrationAppliedConfirmed=true;
  let capabilities;
  for(let n=0;n<6;n++){try{capabilities=await project('/rest/v1/rpc/hb_admin_simulator_capabilities',{method:'POST',body:{},key:credentials.service,jwt:credentials.service});if(Array.isArray(capabilities)&&capabilities.length===1&&capabilities[0].version===1)break;}catch{}if(n<5)await sleep(2000);}
  requireGate(Array.isArray(capabilities)&&capabilities.length===1&&capabilities[0].version===1&&capabilities[0].product==='adigun-simulator','CAPABILITY_RPC_UNCONFIRMED');
  state.stage='hosted_acceptance';
  Object.assign(state,await syntheticSessionAcceptance({management,project,credentials,persistManifest:value=>fs.writeFile(path.join(privateDirectory,'synthetic-cleanup-manifest.json'),JSON.stringify(value),{mode:0o600})}));
  await currentMain({sha,githubToken,fetcher});requireGate(isDeepStrictEqual(await management('/functions/'+FUNCTION),metadata),'FUNCTION_CHANGED_BEFORE_DEPLOY');requireGate(await historyFingerprint(management)===history,'VENDOR_HISTORY_CHANGED');
  state.stage='function_activation';state.functionDeployAttempted=true;
  try{await run({command:supabaseCli,args:['functions','deploy',FUNCTION,'--use-api','--project-ref',PROJECT,'--workdir',packageDirectory],cwd:rootDirectory,env:{...process.env,SUPABASE_ACCESS_TOKEN:token,CI:'true'},logPath:path.join(privateDirectory,'function-deploy.log')});}catch{fail('FUNCTION_DEPLOY_UNCONFIRMED');}
  state.stage='function_verification';
  const after=await management('/functions/'+FUNCTION);requireGate(after.status==='ACTIVE'&&after.version>metadata.version&&after.ezbr_sha256!==metadata.ezbr_sha256&&isDeepStrictEqual(authIdentity(after),authIdentity(metadata)),'FUNCTION_PRESERVATION_UNCONFIRMED');
  const denied=await fetcher('https://'+PROJECT+'.supabase.co/functions/v1/'+FUNCTION,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(20000)});requireGate([401,403].includes(denied.status),'FUNCTION_UNAUTHENTICATED_BOUNDARY_UNCONFIRMED');await denied.body?.cancel().catch(()=>{});
  requireGate(await historyFingerprint(management)===history,'VENDOR_HISTORY_CHANGED');state.functionPublishedConfirmed=true;
  state.stage='verified';
  return {...state,vendorHistoryUnchanged:true,existingManualBaselinePreserved:true,canonicalSourceHashVerified:true,adapterVersionVerified:true,existingFunctionAuthPreserved:true,existingFunctionBackupPrivate:true,rawLogsPublished:false,publicationReady:false};
 }catch(error){if(error.acceptanceReceipt)Object.assign(state,error.acceptanceReceipt);const safe=Error(error.safeProviderInstallCode||'PROVIDER_INSTALL_UNCONFIRMED');safe.installReceipt={...state,...(error.providerMode||{}),error:safe.message,...(error.providerDiagnostic||{}),automaticRetry:false,rawLogsPublished:false};throw safe;}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const mode=process.argv[2];requireGate(process.argv.length===3&&['preflight','release'].includes(mode),'INSTALL_CONTEXT_REJECTED');
  const rootDirectory=fileURLToPath(new URL('../',import.meta.url)),tempDirectory=process.env.RUNNER_TEMP;
  requireGate(process.env.GITHUB_REF==='refs/heads/main'&&process.env.GITHUB_REPOSITORY===REPO&&process.env.ADMIN_PROVIDER_INSTALL_CONFIRMATION==='INSTALL VERIFIED SIMULATOR SIGNOUT'&&path.isAbsolute(tempDirectory||''),'INSTALL_CONTEXT_REJECTED');
  if(mode==='preflight'){await currentMain({sha:process.env.GITHUB_SHA,githubToken:process.env.GITHUB_TOKEN,fetcher:fetch});const directory=await fs.mkdtemp(path.join(tempDirectory,'provider-preflight-'));const before=await capture({token:process.env.SUPABASE_ACCESS_TOKEN,fetcher:fetch,directory:path.join(directory,'snapshot')});installerGate(before.receipt);const client=installerClients({token:process.env.SUPABASE_ACCESS_TOKEN});const mode=await verifyProviderTransactionMode(client.management);await verifySyntheticCleanupVisibility(client.management);console.log(JSON.stringify({...mode,preflightPassed:true,cleanupVisibilityVerified:true,existingManualBaselinePreserved:true,providerWrites:false}));}
  else console.log(JSON.stringify(await executeProviderInstaller({token:process.env.SUPABASE_ACCESS_TOKEN,githubToken:process.env.GITHUB_TOKEN,sha:process.env.GITHUB_SHA,ref:process.env.GITHUB_REF,repository:process.env.GITHUB_REPOSITORY,confirmation:process.env.ADMIN_PROVIDER_INSTALL_CONFIRMATION,rootDirectory,tempDirectory,supabaseCli:process.env.ADMIN_SUPABASE_CLI}),null,2));
 }catch(error){console.error(JSON.stringify(error.installReceipt||{...(error.providerMode||{}),error:error.safeProviderInstallCode||'PROVIDER_INSTALL_PREFLIGHT_UNCONFIRMED',providerWrites:false,rawLogsPublished:false}));process.exitCode=1;}
}
