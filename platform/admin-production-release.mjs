import fs from 'node:fs/promises';
import path from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {adminDeploymentConfiguration} from './admin-deployment-config.mjs';
import {inspectAdminDeployment} from './admin-deployment-preflight.mjs';
import {adminReleaseEvidence as evidence} from './admin-preview-release.mjs';
const repository='HephzibahBehulahHQ/AdigunControl';
const preview='adigun-control-preview',production='adigun-control';
const shaPattern=/^[a-f0-9]{40}$/;
const helperErrors=new Set(['CREDENTIALS_UNAVAILABLE','METADATA_UNAVAILABLE','BINDING_METADATA_UNAVAILABLE','ACTIVE_VERSION_UNCONFIRMED','CONTAINER_METADATA_UNAVAILABLE','CONTAINER_CONFIGURATION_UNAVAILABLE','PUBLIC_PREVIEW_FLAGS_UNCONFIRMED','DOMAIN_METADATA_UNAVAILABLE','ZONE_METADATA_UNAVAILABLE','ROUTE_METADATA_UNAVAILABLE','SOURCE_VERIFICATION_UNAVAILABLE','SOURCE_IS_NOT_CURRENT_MAIN','ACCESS_BOUNDARY_UNCONFIRMED']);
const failure=code=>Object.assign(new Error('Admin production release stopped: '+code+'. No automatic retry or rollback was requested.'),{code,adminProductionReleaseError:true});
const requireGate=(condition,code)=>{if(!condition)throw failure(code);};
export function productionReleasePreflight(report){
 requireGate(report?.readOnly===true&&report.privateValuesDisclosed===false&&report.comparisonMode==='target proposals'&&report.sandboxIsolation==='distinct existing namespaces','PREFLIGHT_UNCONFIRMED');
 for(const [worker,profile]of [[preview,'preview'],[production,'production']]){
  const rows=Array.isArray(report.workers)?report.workers.filter(row=>row.worker===worker&&row.profile===profile):[];
  requireGate(rows.length===1,'PREFLIGHT_UNCONFIRMED');const [row]=rows;
  requireGate(row.bindingProfileCompatible===true&&row.migrationTag==='matches'&&row.activeContainerMetadataReusable===true&&row.sourceAssetAccessGuard==='enabled'&&row.unauthenticatedBoundary==='Access redirect observed','PREFLIGHT_UNCONFIRMED');
  requireGate(['matches','not confirmed'].includes(row.assetRouting),'ASSET_ROUTING_DIFFERENT');
 }
}
export function compareProductionSnapshots(before,after,sourceSha,{activation=false}={}){
 requireGate(isDeepStrictEqual(before.domains,after.domains)&&isDeepStrictEqual(before.routes,after.routes),'DOMAIN_OR_ROUTE_DRIFT');
 for(const worker of [preview,production]){
  const prior=before.workers?.[worker],current=after.workers?.[worker];requireGate(prior&&current,'SNAPSHOT_INCOMPLETE');
  for(const field of ['bindings','subdomain','containers','application'])requireGate(isDeepStrictEqual(prior[field],current[field]),'EXISTING_RESOURCE_DRIFT');
  if(worker===preview||!activation)requireGate(prior.versionId===current.versionId&&prior.tag===current.tag,'UNEXPECTED_VERSION_DRIFT');
 }
 requireGate(before.workers[preview].tag===sourceSha&&after.workers[preview].tag===sourceSha,'SOURCE_IS_NOT_ACTIVE_PREVIEW');
 if(activation)requireGate(after.workers[production].tag===sourceSha&&after.workers[production].versionId!==before.workers[production].versionId,'PRODUCTION_RELEASE_NOT_VERIFIED');
}
function productionConfiguration(config,sourceRoot){
 const proposed=adminDeploymentConfiguration(config,'production');
 requireGate(proposed.name===production&&proposed.main==='backend/workers/worker-admin-production.mjs'&&proposed.vars?.ADIGUN_ADMIN_HOST==='admin.hephzibahbehulah.com'&&proposed.assets?.run_worker_first===true&&proposed.workers_dev===false&&proposed.preview_urls===false&&Array.isArray(proposed.routes)&&proposed.routes.length===0,'RELEASE_TARGET_REJECTED');
 requireGate(![...Object.keys(proposed.vars),...(proposed.secrets?.required||[])].some(name=>name==='ADIGUN_CLOUDFLARE_ACCOUNT_ID'||/PREVIEW|ISOLATED/.test(name)),'PREVIEW_ONLY_CONFIGURATION_REJECTED');
 requireGate(proposed.durable_objects?.bindings?.length===1&&proposed.durable_objects.bindings[0].name==='Sandbox'&&proposed.durable_objects.bindings[0].class_name==='Sandbox'&&!proposed.durable_objects.bindings[0].script_name,'PRODUCTION_STATEFUL_PROFILE_REJECTED');
 requireGate(proposed.migrations?.length===1&&proposed.migrations[0].tag==='adigun-sandbox-v1'&&isDeepStrictEqual(proposed.migrations[0].new_sqlite_classes,['Sandbox'])&&Object.keys(proposed.migrations[0]).sort().join(',')==='new_sqlite_classes,tag','PRODUCTION_STATEFUL_PROFILE_REJECTED');
 requireGate(proposed.containers?.length===1&&proposed.containers[0].class_name==='Sandbox'&&proposed.containers[0].name==='adigun-control-production-sandbox','PRODUCTION_STATEFUL_PROFILE_REJECTED');
 return {...proposed,main:path.resolve(sourceRoot,proposed.main),assets:{...proposed.assets,directory:path.resolve(sourceRoot,proposed.assets.directory)},containers:proposed.containers.map(container=>({...container,images:Object.fromEntries(Object.entries(container.images||{}).map(([name,image])=>[name,image.dockerfile?{...image,dockerfile:path.resolve(sourceRoot,image.dockerfile)}:image]))}))};
}
async function execute(options,markActivation){
 const {config,controllerSha,sourceSha,ref,repositoryName,confirmation,token,githubToken,sourceRoot,tempRoot,wranglerCli,fetcher=fetch,run=evidence.runPrivate,inspect=inspectAdminDeployment,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}=options;
 requireGate(ref==='refs/heads/main'&&repositoryName===repository&&shaPattern.test(controllerSha||'')&&shaPattern.test(sourceSha||'')&&confirmation==='DEPLOY ADMIN PRODUCTION','RELEASE_CONTEXT_REJECTED');
 requireGate([sourceRoot,tempRoot,wranglerCli].every(value=>typeof value==='string'&&path.isAbsolute(value)),'RELEASE_PATHS_UNCONFIRMED');
 const generated=productionConfiguration(config,sourceRoot);
 const tool=JSON.parse(await fs.readFile(path.resolve(wranglerCli,'../../package.json'),'utf8'));requireGate(tool.name==='wrangler'&&tool.version==='4.158.0','WRANGLER_VERSION_REJECTED');
 await evidence.verifyMain(controllerSha,githubToken,fetcher);
 productionReleasePreflight(await inspect({config,token,fetcher,proposedProfiles:true}));
 const request=evidence.provider(config,token,fetcher),before=await evidence.snapshot(config,request);
 requireGate(before.workers[preview].tag===sourceSha,'SOURCE_IS_NOT_ACTIVE_PREVIEW');
 requireGate(before.workers[production].tag!==sourceSha,'PRODUCTION_SOURCE_ALREADY_ACTIVE');
 const namespaces=[preview,production].map(worker=>before.workers[worker].bindings.filter(binding=>binding.name==='Sandbox'));
 requireGate(namespaces.every(rows=>rows.length===1)&&namespaces[0][0].namespace_id!==namespaces[1][0].namespace_id,'NAMESPACE_ISOLATION_UNCONFIRMED');
 const temporary=await fs.mkdtemp(path.join(tempRoot,'admin-production-release-'));await fs.chmod(temporary,0o700);
 // Accepted source is verified before it executes; build children receive no deployment credentials.
 const buildEnvironment={PATH:process.env.PATH,TMPDIR:temporary,CI:'true',GITHUB_SHA:sourceSha};
 const checkoutLog=path.join(temporary,'source-checkout.log');
 try{await run({command:'git',args:['rev-parse','HEAD'],cwd:sourceRoot,env:buildEnvironment,logPath:checkoutLog});}catch{throw failure('SOURCE_CHECKOUT_UNCONFIRMED');}
 requireGate((await fs.readFile(checkoutLog,'utf8')).trim()===sourceSha,'SOURCE_CHECKOUT_UNCONFIRMED');
 const testFiles=(await fs.readdir(path.join(sourceRoot,'platform'))).filter(name=>name.endsWith('.test.mjs')).sort().map(name=>'platform/'+name);
 requireGate(testFiles.length>0&&testFiles.every(name=>/^platform\/[a-z0-9.-]+\.test\.mjs$/i.test(name)),'SOURCE_TESTS_UNCONFIRMED');
 try{
  await run({command:process.execPath,args:['--test',...testFiles],cwd:sourceRoot,env:buildEnvironment,logPath:path.join(temporary,'accepted-source-tests.log')});
  await run({command:process.execPath,args:['platform/build.mjs'],cwd:sourceRoot,env:buildEnvironment,logPath:path.join(temporary,'accepted-source-build.log')});
 }catch{throw failure('ACCEPTED_SOURCE_VALIDATION_FAILED');}
 const build=JSON.parse(await fs.readFile(path.join(sourceRoot,'dist-admin/_hb/status-build.json'),'utf8'));requireGate(build.commitHash===sourceSha,'BUILD_IDENTITY_REJECTED');
 const configPath=path.join(temporary,'production.json');await fs.writeFile(configPath,JSON.stringify(generated),{mode:0o600,flag:'wx'});
 const baseArgs=[wranglerCli,'deploy','--config',configPath,'--containers-rollout=none','--no-autoconfig','--tag',sourceSha];
 const environment={...process.env,CLOUDFLARE_API_TOKEN:token,CI:'true',WRANGLER_SEND_METRICS:'false',WRANGLER_LOG_PATH:path.join(temporary,'wrangler-internal.log')};
 try{await run({command:process.execPath,args:[...baseArgs,'--dry-run','--outdir',path.join(temporary,'local-dry-run')],cwd:sourceRoot,env:environment,logPath:path.join(temporary,'dry-run.log')});}catch{throw failure('LOCAL_DRY_RUN_FAILED');}
 await evidence.verifyMain(controllerSha,githubToken,fetcher);
 compareProductionSnapshots(before,await evidence.snapshot(config,request),sourceSha);
 productionReleasePreflight(await inspect({config,token,fetcher,proposedProfiles:true}));
 await evidence.verifyMain(controllerSha,githubToken,fetcher);
 markActivation();
 try{await run({command:process.execPath,args:baseArgs,cwd:sourceRoot,env:environment,logPath:path.join(temporary,'production-deploy.log')});}catch{throw failure('PRODUCTION_ACTIVATION_UNCONFIRMED');}
 let verified=false;
 for(let attempt=0;attempt<6;attempt++){
  const after=await evidence.snapshot(config,request);
  try{compareProductionSnapshots(before,after,sourceSha,{activation:true});verified=true;break;}
  catch(error){if(error.code!=='PRODUCTION_RELEASE_NOT_VERIFIED'||attempt===5)throw error;await sleep(5000);}
 }
 requireGate(verified,'PRODUCTION_RELEASE_NOT_VERIFIED');
 await evidence.accessBoundary(fetcher,'admin.hephzibahbehulah.com');await evidence.accessBoundary(fetcher,'admin-preview.hephzibahbehulah.com');
 return {target:production,sourceCommit:sourceSha,controllerCommit:controllerSha,localDryRun:true,activationAttempted:true,productionPublished:true,productionVersionTagMatches:true,previewUnchanged:true,bindingIdentitiesPreserved:true,containerReferencesPreserved:true,containerApplicationConfigurationCompared:true,hostnameMappingsPreserved:true,publicPreviewUrlsDisabled:true,unauthenticatedAccessDenied:true,rawLogsPublished:false,
  verifiedResourceScope:'Known Admin bindings, Container references, returned application configuration and hostname mappings',authenticatedOwnerAcceptance:'required',liveAssetRoutingMetadata:'not inferred from source',publicationReady:false};
}
export async function publishAdminProduction(options){
 let activationAttempted=false;
 try{return await execute(options,()=>{activationAttempted=true;});}
 catch(error){const safe=error?.adminProductionReleaseError?error:failure(error?.adminPreviewReleaseError&&helperErrors.has(error.code)?error.code:'PRODUCTION_RELEASE_UNCONFIRMED');safe.activationAttempted=activationAttempted;throw safe;}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  requireGate(process.argv.length===2,'RELEASE_CONTEXT_REJECTED');
  const sourceRoot=process.env.ADMIN_ACCEPTED_SOURCE_ROOT;requireGate(typeof sourceRoot==='string'&&path.isAbsolute(sourceRoot),'RELEASE_PATHS_UNCONFIRMED');
  const config=JSON.parse(await fs.readFile(path.join(sourceRoot,'wrangler.json'),'utf8'));
  const receipt=await publishAdminProduction({config,controllerSha:process.env.GITHUB_SHA,sourceSha:process.env.ADMIN_ACCEPTED_PREVIEW_COMMIT,ref:process.env.GITHUB_REF,repositoryName:process.env.GITHUB_REPOSITORY,confirmation:process.env.ADMIN_PRODUCTION_CONFIRMATION,token:process.env.CLOUDFLARE_API_TOKEN,githubToken:process.env.GITHUB_TOKEN,sourceRoot,tempRoot:process.env.RUNNER_TEMP,wranglerCli:process.env.ADMIN_WRANGLER_CLI});console.log(JSON.stringify(receipt,null,2));
 }catch(error){console.error(JSON.stringify({error:error?.adminProductionReleaseError?error.message:'Admin production release stopped. Review private runner evidence.',activationAttempted:error?.activationAttempted===true,automaticRetry:false,rawLogsPublished:false}));process.exitCode=1;}
}
