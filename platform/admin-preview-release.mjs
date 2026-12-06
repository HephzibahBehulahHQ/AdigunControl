import fs from 'node:fs/promises';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {isDeepStrictEqual} from 'node:util';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {adminDeploymentConfiguration} from './admin-deployment-config.mjs';
import {inspectAdminDeployment} from './admin-deployment-preflight.mjs';

const repository='HephzibahBehulahHQ/AdigunControl';
const preview='adigun-control-preview';
const production='adigun-control';
const loginHost='wispy-salad-ae7d.cloudflareaccess.com';
const domain='hephzibahbehulah.com';
const versionPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const idPattern=/^[a-f0-9]{32}$/i;
const commitPattern=/^[a-f0-9]{40}$/i;
const workers=[{name:preview,host:'admin-preview.'+domain},{name:production,host:'admin.'+domain}];
const failure=code=>Object.assign(new Error('Admin preview release stopped: '+code+'. No automatic retry or rollback was requested.'),{code,adminPreviewReleaseError:true});
const requireGate=(condition,code)=>{if(!condition)throw failure(code);};
const stable=value=>Array.isArray(value)?value.map(stable):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])])):value;
const ordered=values=>values.map(stable).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));

async function json(response) {
  requireGate(response.ok&&response.headers.get('content-type')?.includes('application/json'),'METADATA_UNAVAILABLE');
  const reader=response.body?.getReader();requireGate(reader,'METADATA_UNAVAILABLE');
  const chunks=[];let size=0;
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;requireGate(size<=1024*1024,'METADATA_UNAVAILABLE');chunks.push(value);}}
  catch {try{await reader.cancel();}catch{}throw failure('METADATA_UNAVAILABLE');}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength;}
  try{return JSON.parse(new TextDecoder().decode(bytes));}catch{throw failure('METADATA_UNAVAILABLE');}
}
function provider(config,token,fetcher) {
  requireGate(idPattern.test(config?.account_id||'')&&typeof token==='string'&&token.length>0,'CREDENTIALS_UNAVAILABLE');
  return async endpoint=>{
    try {
      const response=await fetcher('https://api.cloudflare.com/client/v4'+endpoint,{method:'GET',headers:{authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
      const body=await json(response);requireGate(body?.success===true&&body.result!==undefined,'METADATA_UNAVAILABLE');return body.result;
    } catch {throw failure('METADATA_UNAVAILABLE');}
  };
}
function bindingSnapshot(settings) {
  requireGate(Array.isArray(settings?.bindings)&&settings.bindings.length>0,'BINDING_METADATA_UNAVAILABLE');
  requireGate(new Set(settings.bindings.map(binding=>binding.name)).size===settings.bindings.length,'BINDING_METADATA_UNAVAILABLE');
  return ordered(settings.bindings.map(binding=>{
    requireGate(typeof binding.name==='string'&&typeof binding.type==='string','BINDING_METADATA_UNAVAILABLE');
    const fields=binding.type==='secret_text'?['name','type']:['name','type','text','namespace','namespace_id','class_name','script_name','environment','simple'];
    return Object.fromEntries(fields.filter(key=>Object.hasOwn(binding,key)).map(key=>[key,binding[key]]));
  }));
}
function activeDeployment(result) {
  const record=result?.deployments?.[0],versions=record?.versions;
  requireGate(Array.isArray(versions)&&versions.length===1&&versions[0].percentage===100&&versionPattern.test(versions[0].version_id||''),'ACTIVE_VERSION_UNCONFIRMED');
  return versions[0].version_id;
}
async function snapshot(config,request) {
  const account='/accounts/'+config.account_id;
  const domains=await request(account+'/workers/domains');
  requireGate(Array.isArray(domains),'DOMAIN_METADATA_UNAVAILABLE');
  const knownDomains=domains.filter(item=>workers.some(worker=>worker.host===item.hostname||worker.name===item.service));
  requireGate(knownDomains.length===2&&knownDomains.every(item=>typeof item.id==='string'&&item.id.length>0&&item.id.length<=128)&&workers.every(worker=>knownDomains.some(item=>item.hostname===worker.host&&item.service===worker.name)),'DOMAIN_METADATA_UNAVAILABLE');
  const zones=await request('/zones?'+new URLSearchParams({name:domain,'account.id':config.account_id}));
  requireGate(Array.isArray(zones)&&zones.length===1&&zones[0].name===domain&&idPattern.test(zones[0].id||'')&&zones[0].account?.id===config.account_id,'ZONE_METADATA_UNAVAILABLE');
  const routes=await request('/zones/'+zones[0].id+'/workers/routes');
  requireGate(Array.isArray(routes),'ROUTE_METADATA_UNAVAILABLE');
  const knownRoutes=routes.filter(route=>workers.some(worker=>route.script===worker.name||String(route.pattern||'').includes(worker.host)));
  const result={domains:ordered(knownDomains.map(item=>({id:item.id,hostname:item.hostname,service:item.service,environment:item.environment}))),routes:ordered(knownRoutes),workers:{}};
  for(const worker of workers) {
    const prefix=account+'/workers/scripts/'+worker.name;
    const settings=await request(prefix+'/settings');
    const subdomain=await request(prefix+'/subdomain');
    requireGate(subdomain?.enabled===false&&subdomain.previews_enabled===false,'PUBLIC_PREVIEW_FLAGS_UNCONFIRMED');
    const versionId=activeDeployment(await request(prefix+'/deployments'));
    const version=await request(prefix+'/versions/'+versionId);
    requireGate(version?.id===versionId&&Array.isArray(version.resources?.script_runtime?.containers)&&version.resources.script_runtime.containers.length===1,'CONTAINER_METADATA_UNAVAILABLE');
    const applicationName=worker.name===preview?'adigun-control-preview-sandbox':'adigun-control-production-sandbox';
    const activeContainer=version.resources.script_runtime.containers[0];
    requireGate(activeContainer?.name===applicationName&&activeContainer.class_name==='Sandbox'&&activeContainer.images&&typeof activeContainer.images==='object'&&!Array.isArray(activeContainer.images)&&Object.keys(activeContainer.images).join(',')==='sandbox'&&typeof activeContainer.images.sandbox==='string'&&activeContainer.images.sandbox.length>0&&activeContainer.images.sandbox.length<=4096,'CONTAINER_METADATA_UNAVAILABLE');
    const applications=await request(account+'/containers/applications?name='+applicationName);
    const sandbox=settings?.bindings?.find(binding=>binding.name==='Sandbox');
    requireGate(idPattern.test(sandbox?.namespace_id||'')&&Array.isArray(applications),'CONTAINER_METADATA_UNAVAILABLE');
    const activeBindings=version.resources.bindings;
    requireGate(Array.isArray(activeBindings),'CONTAINER_METADATA_UNAVAILABLE');
    const versionSandbox=activeBindings.filter(binding=>binding.name==='Sandbox');
    requireGate(versionSandbox.length===1&&versionSandbox[0].namespace_id===sandbox.namespace_id&&versionSandbox[0].class_name==='Sandbox'&&versionSandbox[0].type==='durable_object_namespace'&&(versionSandbox[0].script_name==null||versionSandbox[0].script_name===worker.name),'CONTAINER_METADATA_UNAVAILABLE');
    const matches=applications.filter(application=>application?.name===applicationName&&application.durable_objects?.namespace_id===sandbox.namespace_id);
    requireGate(matches.length===1&&matches[0].id===sandbox.namespace_id&&matches[0].scheduling_policy==='durable_object','CONTAINER_METADATA_UNAVAILABLE');
    requireGate(matches[0].configuration!==null&&typeof matches[0].configuration==='object'&&!Array.isArray(matches[0].configuration),'CONTAINER_CONFIGURATION_UNAVAILABLE');
    result.workers[worker.name]={bindings:bindingSnapshot(settings),subdomain:{enabled:false,previews_enabled:false},versionId,
      containers:stable(version.resources.script_runtime.containers),tag:version.annotations?.['workers/tag']??null,
      application:{id:matches[0].id,name:matches[0].name,namespace:matches[0].durable_objects.namespace_id,schedulingPolicy:matches[0].scheduling_policy,configuration:stable(matches[0].configuration)}};
  }
  return result;
}
export function comparePreviewSnapshots(before,after,sha,{activation=false}={}) {
  requireGate(isDeepStrictEqual(before.domains,after.domains)&&isDeepStrictEqual(before.routes,after.routes),'DOMAIN_OR_ROUTE_DRIFT');
  for(const worker of workers) {
    const previous=before.workers?.[worker.name],current=after.workers?.[worker.name];
    requireGate(previous&&current,'SNAPSHOT_INCOMPLETE');
    for(const key of ['bindings','subdomain','containers','application'])requireGate(isDeepStrictEqual(previous[key],current[key]),'EXISTING_RESOURCE_DRIFT');
    if(worker.name===production||!activation)requireGate(previous.versionId===current.versionId,'UNEXPECTED_VERSION_DRIFT');
  }
  if(activation)requireGate(after.workers[preview].tag===sha&&after.workers[preview].versionId!==before.workers[preview].versionId,'PREVIEW_RELEASE_NOT_VERIFIED');
}
async function verifyMain(sha,githubToken,fetcher) {
  requireGate(typeof githubToken==='string'&&githubToken.length>0,'SOURCE_VERIFICATION_UNAVAILABLE');
  try {
    const response=await fetcher('https://api.github.com/repos/'+repository+'/branches/main',{method:'GET',headers:{authorization:'Bearer '+githubToken,accept:'application/vnd.github+json','user-agent':'AdigunControl-Preview-Release'},redirect:'error',signal:AbortSignal.timeout(15000)});
    const body=await json(response);requireGate(body?.commit?.sha===sha,'SOURCE_IS_NOT_CURRENT_MAIN');
  }catch(error){throw error.adminPreviewReleaseError?error:failure('SOURCE_VERIFICATION_UNAVAILABLE');}
}
function releasePreflight(report) {
  const candidates=Array.isArray(report?.workers)?report.workers.filter(worker=>worker.worker===preview&&worker.profile==='preview'):[];
  requireGate(candidates.length===1,'PREFLIGHT_UNCONFIRMED');
  const [candidate]=candidates;
  requireGate(report?.readOnly===true&&report.privateValuesDisclosed===false&&report.comparisonMode==='target proposals'&&report.sandboxIsolation==='distinct existing namespaces','PREFLIGHT_UNCONFIRMED');
  requireGate(candidate?.bindingProfileCompatible===true&&candidate.migrationTag==='matches'&&candidate.activeContainerMetadataReusable===true&&candidate.sourceAssetAccessGuard==='enabled'&&candidate.unauthenticatedBoundary==='Access redirect observed','PREFLIGHT_UNCONFIRMED');
  requireGate(['matches','not confirmed'].includes(candidate.assetRouting),'ASSET_ROUTING_DIFFERENT');
  // Unreturned live asset metadata remains unknown. The source guard is positive; authenticated acceptance is later.
}
async function accessBoundary(fetcher,host='admin-preview.'+domain) {
  requireGate(workers.some(worker=>worker.host===host),'ACCESS_BOUNDARY_UNCONFIRMED');
  for(const resource of ['/','/admin/','/admin/tools/','/admin/cyber-os/','/api/admin/security/session','/_hb/admin-shell.js']) {
    try {
      const response=await fetcher('https://'+host+resource,{method:'GET',redirect:'manual',signal:AbortSignal.timeout(15000)});
      const target=new URL(response.headers.get('location')||'');
      requireGate([302,303,307,308].includes(response.status)&&target.protocol==='https:'&&target.hostname===loginHost,'ACCESS_BOUNDARY_UNCONFIRMED');
      try{await response.body?.cancel();}catch{}
    }catch{throw failure('ACCESS_BOUNDARY_UNCONFIRMED');}
  }
}
async function executeAdminPreviewRelease({config,sha,ref,repositoryName,confirmation,token,githubToken,rootDir,tempRoot,wranglerCli,
  fetcher=fetch,run=runPrivate,inspect=inspectAdminDeployment,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))},markActivation) {
  requireGate(ref==='refs/heads/main'&&repositoryName===repository&&commitPattern.test(sha||'')&&confirmation==='DEPLOY ADMIN PREVIEW','RELEASE_CONTEXT_REJECTED');
  requireGate(path.isAbsolute(rootDir||'')&&path.isAbsolute(tempRoot||'')&&path.isAbsolute(wranglerCli||''),'RELEASE_PATHS_UNCONFIRMED');
  const proposed=adminDeploymentConfiguration(config,'preview');
  requireGate(proposed.name===preview&&proposed.vars.ADIGUN_ADMIN_HOST==='admin-preview.'+domain&&proposed.assets.run_worker_first===true&&proposed.workers_dev===false&&proposed.preview_urls===false&&Array.isArray(proposed.routes)&&proposed.routes.length===0,'RELEASE_TARGET_REJECTED');
  const packageFile=path.resolve(wranglerCli,'../../package.json');
  const tool=JSON.parse(await fs.readFile(packageFile,'utf8'));requireGate(tool.name==='wrangler'&&tool.version==='4.158.0','WRANGLER_VERSION_REJECTED');
  const build=JSON.parse(await fs.readFile(path.join(rootDir,'dist-admin/_hb/status-build.json'),'utf8'));requireGate(build.commitHash===sha,'BUILD_IDENTITY_REJECTED');
  await verifyMain(sha,githubToken,fetcher);
  releasePreflight(await inspect({config,token,fetcher,proposedProfiles:true}));
  const request=provider(config,token,fetcher),before=await snapshot(config,request);
  requireGate(before.workers[preview].tag!==sha,'PREVIEW_SOURCE_ALREADY_ACTIVE');
  const temporary=await fs.mkdtemp(path.join(tempRoot,'admin-preview-release-'));await fs.chmod(temporary,0o700);
  const configuration={...proposed,main:path.resolve(rootDir,proposed.main),assets:{...proposed.assets,directory:path.resolve(rootDir,proposed.assets.directory)},
    containers:proposed.containers.map(container=>({...container,images:Object.fromEntries(Object.entries(container.images||{}).map(([name,image])=>[name,image.dockerfile?{...image,dockerfile:path.resolve(rootDir,image.dockerfile)}:image]))}))};
  const configPath=path.join(temporary,'preview.json');await fs.writeFile(configPath,JSON.stringify(configuration),{mode:0o600,flag:'wx'});
  const baseArgs=[wranglerCli,'deploy','--config',configPath,'--containers-rollout=none','--no-autoconfig','--tag',sha];
  const environment={...process.env,CLOUDFLARE_API_TOKEN:token,CI:'true',WRANGLER_SEND_METRICS:'false',WRANGLER_LOG_PATH:path.join(temporary,'wrangler-internal.log')};
  try {await run({command:process.execPath,args:[...baseArgs,'--dry-run','--outdir',path.join(temporary,'local-dry-run')],cwd:rootDir,env:environment,logPath:path.join(temporary,'dry-run.log')});}
  catch {throw failure('LOCAL_DRY_RUN_FAILED');}
  await verifyMain(sha,githubToken,fetcher);
  comparePreviewSnapshots(before,await snapshot(config,request),sha);
  releasePreflight(await inspect({config,token,fetcher,proposedProfiles:true}));
  await verifyMain(sha,githubToken,fetcher);
  markActivation();
  try {await run({command:process.execPath,args:baseArgs,cwd:rootDir,env:environment,logPath:path.join(temporary,'preview-deploy.log')});}
  catch {throw failure('PREVIEW_ACTIVATION_UNCONFIRMED');}
  // Poll read-only evidence only. Never repeat the deploy or automatically roll back an unconfirmed result.
  let verified=false;
  for(let attempt=0;attempt<6;attempt++) {
    const after=await snapshot(config,request);
    try {comparePreviewSnapshots(before,after,sha,{activation:true});verified=true;break;}
    catch(error){if(error.code!=='PREVIEW_RELEASE_NOT_VERIFIED'||attempt===5)throw error;await sleep(5000);}
  }
  requireGate(verified,'PREVIEW_RELEASE_NOT_VERIFIED');await accessBoundary(fetcher);
  return {target:preview,sourceCommit:sha,localDryRun:true,activationAttempted:true,previewActivated:true,previewVersionTagMatches:true,bindingIdentitiesPreserved:true,containerReferencesPreserved:true,containerApplicationConfigurationCompared:true,hostnameMappingsPreserved:true,productionUnchanged:true,publicPreviewUrlsDisabled:true,unauthenticatedAccessDenied:true,
    verifiedResourceScope:'Known Admin bindings, Container references, returned application configuration and hostname mappings',rawLogsPublished:false,productionPublished:false,authenticatedOwnerAcceptance:'required',liveAssetRoutingMetadata:'not inferred from source',publicationReady:false};
}
export async function publishAdminPreview(options) {
  let activationAttempted=false;
  try{return await executeAdminPreviewRelease(options,()=>{activationAttempted=true;});}
  catch(error){const safe=error?.adminPreviewReleaseError?error:failure('PREVIEW_RELEASE_UNCONFIRMED');safe.activationAttempted=activationAttempted;throw safe;}
}
async function runPrivate({command,args,cwd,env,logPath}) {
  const log=await fs.open(logPath,'wx',0o600);
  try {await new Promise((resolve,reject)=>{
    const child=spawn(command,args,{cwd,env,stdio:['ignore',log.fd,log.fd],timeout:10*60*1000});
    child.once('error',()=>reject(failure('CLI_OPERATION_UNCONFIRMED')));
    child.once('close',code=>code===0?resolve():reject(failure('CLI_OPERATION_UNCONFIRMED')));
  });}finally{await log.close();}
}
// Shared evidence/runner primitives; each publisher retains a fixed target and separate activation gate.
export const adminReleaseEvidence=Object.freeze({provider,snapshot,verifyMain,accessBoundary,runPrivate});
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href) {
  try {
    requireGate(process.argv.length===2,'RELEASE_CONTEXT_REJECTED');
    const rootDir=fileURLToPath(new URL('../',import.meta.url)),config=JSON.parse(await fs.readFile(path.join(rootDir,'wrangler.json'),'utf8'));
    const receipt=await publishAdminPreview({config,sha:process.env.GITHUB_SHA,ref:process.env.GITHUB_REF,repositoryName:process.env.GITHUB_REPOSITORY,confirmation:process.env.ADMIN_PREVIEW_CONFIRMATION,
      token:process.env.CLOUDFLARE_API_TOKEN,githubToken:process.env.GITHUB_TOKEN,rootDir,tempRoot:process.env.RUNNER_TEMP,wranglerCli:process.env.ADMIN_WRANGLER_CLI});
    console.log(JSON.stringify(receipt,null,2));
  }catch(error){console.error(JSON.stringify({error:error.adminPreviewReleaseError?failure(error.code).message:'Admin preview release stopped. Review private runner evidence; no automatic retry was requested.',activationAttempted:error.activationAttempted===true,automaticRetry:false,productionPublished:false,rawLogsPublished:false}));process.exitCode=1;}
}
