import fs from 'node:fs';
import {adminDeploymentConfiguration} from './admin-deployment-config.mjs';
import {pathToFileURL} from 'node:url';
const profiles = [
  {name:'adigun-control-preview',host:'admin-preview.hephzibahbehulah.com',label:'preview',sandbox:'adigun-control-preview-sandbox'},
  {name:'adigun-control',host:'admin.hephzibahbehulah.com',label:'production',sandbox:'adigun-control-production-sandbox'}
];
const expectedLogin = 'wispy-salad-ae7d.cloudflareaccess.com';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const namespaceId = /^[a-f0-9]{32}$/i;
const state = value => value ? 'matches' : 'different';
const notConfirmed = 'not confirmed';
const apiOrigin = 'https://api.cloudflare.com/client/v4';

// Read only bounded JSON, and never put provider bodies, paths or values into errors.
async function boundedJson(response) {
  if (!response.headers.get('content-type')?.includes('application/json')) throw Error('Metadata unavailable');
  const reader=response.body?.getReader();if(!reader)throw Error('Metadata unavailable');
  const chunks=[];let size=0;
  try {
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>1024*1024)throw Error('Metadata unavailable');chunks.push(value);}
  } catch {try{await reader.cancel();}catch{}throw Error('Metadata unavailable');}
  const bytes=new Uint8Array(size);let offset=0;for(const value of chunks){bytes.set(value,offset);offset+=value.byteLength;}
  return JSON.parse(new TextDecoder().decode(bytes));
}
function compare(config, profile, settings) {
  const bindings=Array.isArray(settings?.bindings)?settings.bindings:[];
  if(!bindings.length)throw Error('Binding metadata unavailable');
  const byName=new Map(bindings.map(binding=>[binding.name,binding]));
  const expected=new Map([['ASSETS','assets'],['AI','ai'],['AI_SEARCH','ai_search_namespace']]);
  for(const name of config.secrets?.required||[])expected.set(name,'secret_text');
  for(const name of Object.keys(config.vars||{}))expected.set(name,'plain_text');
  for(const binding of config.durable_objects?.bindings||[])expected.set(binding.name,'durable_object_namespace');
  for(const binding of config.ratelimits||[])expected.set(binding.name,'ratelimit');
  const missing=[],different=[],unrepresented=[];
  for(const[name,type]of expected){const actual=byName.get(name);if(!actual)missing.push(name);else if(actual.type!==type)different.push(name);}
  // Existing secret values persist; never copy them into a generated file or report.
  for(const actual of bindings)if(!expected.has(actual.name)&&actual.type!=='secret_text')unrepresented.push(actual.name);
  const variables=Object.entries({...config.vars,ADIGUN_ADMIN_HOST:profile.host}).map(([name,value])=>({name,state:state(byName.get(name)?.type==='plain_text'&&byName.get(name)?.text===value)}));
  const rates=(config.ratelimits||[]).map(rate=>{const actual=byName.get(rate.name);return{name:rate.name,namespace:state(String(actual?.namespace_id)===String(rate.namespace_id)),policy:actual?.simple?state(actual.simple.limit===rate.simple.limit&&actual.simple.period===rate.simple.period):'not returned'};});
  const objects=(config.durable_objects?.bindings||[]).map(binding=>({name:binding.name,class:state(byName.get(binding.name)?.class_name===binding.class_name),identityPresent:namespaceId.test(byName.get(binding.name)?.namespace_id||'')}));
  const search=byName.get('AI_SEARCH');const namespace=search?.namespace;
  const expectedNamespace=config.ai_search_namespaces?.find(item=>item.binding==='AI_SEARCH')?.namespace;
  const searchState=typeof namespace==='string'?state(namespace===expectedNamespace):'not returned';
  const compatible=!missing.length&&!different.length&&!unrepresented.length&&variables.every(item=>item.state==='matches')&&rates.every(item=>item.namespace==='matches'&&item.policy==='matches')&&objects.every(item=>item.class==='matches'&&item.identityPresent)&&searchState==='matches';
  return {worker:profile.name,profile:profile.label,bindingShape:{missingFromLive:missing,typeDifferences:different,notRepresentedInSourceCount:unrepresented.length},variables,rates,durableObjects:objects,aiSearchNamespace:searchState,assetRouting:notConfirmed,bindingProfileCompatible:compatible,sourceProfileCompatible:false,publicationReady:false};
}
function migrationState(config, script, version) {
  const expected=config.migrations?.at(-1)?.tag;
  if(typeof expected!=='string'||!expected)return notConfirmed;
  const global=script?.migration_tag,active=version?.resources?.script_runtime?.migration_tag;
  const observed=[global,active].filter(value=>typeof value==='string'&&value.length>0);
  if(!observed.length)return notConfirmed;
  return observed.every(value=>value===expected)?'matches':'different';
}
async function activeVersion(profile, request) {
  // Wrangler's official deployment reader uses result.deployments[0] as latest.
  const deployments=await request('/workers/scripts/'+profile.name+'/deployments');
  const latest=deployments?.deployments?.[0];
  const versions=latest?.versions;
  // A split rollout needs a complete multi-version review, not a guessed single version.
  if(!Array.isArray(versions)||versions.length!==1||versions[0]?.percentage!==100||!uuid.test(versions[0]?.version_id||''))return null;
  const version=await request('/workers/scripts/'+profile.name+'/versions/'+versions[0].version_id);
  if(!version||version.id!==versions[0].version_id||!version.resources)return null;
  return version;
}
function assetState(config, version) {
  // SDK types currently omit assets; probe only this exact resource field when returned.
  // Missing values must not inherit the source default or unrelated script settings.
  const assets=version?.resources?.assets?.config;
  if(typeof assets?.run_worker_first!=='boolean'||typeof config.assets?.run_worker_first!=='boolean')return notConfirmed;
  return state(assets.run_worker_first===config.assets.run_worker_first);
}
async function containerState(config, profile, settings, request) {
  const unknown={sourceName:notConfirmed,workerDerivedNameMatches:false,namespace:notConfirmed,schedulingPolicy:notConfirmed,identityPresent:false,identityMatchesNamespace:notConfirmed};
  const sandbox=settings.bindings.find(binding=>binding.name==='Sandbox');
  if(!namespaceId.test(sandbox?.namespace_id||''))return unknown;
  const declared=config.containers?.find(container=>container.class_name==='Sandbox');
  if(!declared)return unknown;
  const expectedName=profile.sandbox,derivedName=profile.name+'-sandbox';
  // Queries are restricted to the two known source/Worker-derived identities, never arbitrary account apps.
  const names=[...new Set([expectedName,derivedName])];
  const results=await Promise.all(names.map(name=>request('/containers/applications?name='+encodeURIComponent(name))));
  if(results.some(result=>!Array.isArray(result)))return unknown;
  const matches=new Map();
  for(const result of results)for(const application of result){
    if(application?.durable_objects?.namespace_id!==sandbox.namespace_id)continue;
    if(typeof application.id!=='string'||(!uuid.test(application.id)&&!namespaceId.test(application.id)))continue;
    matches.set(application.id,application);
  }
  if(matches.size!==1)return unknown;
  const [application]=matches.values();
  return {sourceName:state(application.name===expectedName),workerDerivedNameMatches:application.name===derivedName,namespace:'matches',schedulingPolicy:state(application.scheduling_policy===declared.scheduling_policy),identityPresent:true,identityMatchesNamespace:state(application.id===sandbox.namespace_id)};
}
function activeContainerMetadataReuse(config, profile, settings, version, application) {
  // Wrangler4.158 copies this active-version metadata verbatim for --containers-rollout=none.
  // Missing image metadata cannot be replaced with a source Dockerfile or inferred from an app name.
  const declared=config.containers;
  const active=version?.resources?.script_runtime?.containers;
  const denied=reason=>({reusable:false,reason});
  if(!Array.isArray(declared)||declared.length!==1)return denied('unexpected-source-container-shape');
  if(!Array.isArray(active))return denied('runtime-containers-not-returned');
  if(active.length!==1)return denied('unexpected-active-container-shape');
  const [expected]=declared,[container]=active;
  if(expected?.class_name!=='Sandbox'||expected.name!==profile.sandbox||container?.class_name!=='Sandbox'||container.name!==expected.name)return denied('active-container-identity-different');
  const images=container.images;
  if(!images||typeof images!=='object'||Array.isArray(images))return denied('runtime-images-not-returned');
  const names=Object.keys(expected.images||{}).sort(),actualNames=Object.keys(images).sort();
  if(!names.length||names.join('\0')!==actualNames.join('\0'))return denied('active-image-names-different');
  if(!actualNames.every(name=>typeof images[name]==='string'&&images[name].length>0&&images[name].length<=4096&&!/[\s\u0000-\u001f\u007f]/.test(images[name])))return denied('invalid-active-image-reference');
  const live=settings.bindings.filter(binding=>binding.name==='Sandbox');
  const versionBindings=version.resources.bindings;
  if(live.length!==1||!Array.isArray(versionBindings))return denied('version-namespace-not-confirmed');
  const activeBindings=versionBindings.filter(binding=>binding.name==='Sandbox');
  if(activeBindings.length!==1)return denied('ambiguous-version-namespace');
  const binding=activeBindings[0];
  if(live[0].type!=='durable_object_namespace'||live[0].class_name!=='Sandbox'||binding.type!=='durable_object_namespace'||binding.class_name!=='Sandbox'||!namespaceId.test(binding.namespace_id||'')||binding.namespace_id!==live[0].namespace_id)return denied('version-namespace-different');
  if(binding.script_name!=null&&binding.script_name!==profile.name)return denied('version-namespace-different');
  if(!(application.sourceName==='matches'&&application.namespace==='matches'&&application.schedulingPolicy==='matches'&&application.identityPresent===true&&application.identityMatchesNamespace==='matches'))return denied('container-application-not-confirmed');
  return {reusable:true,reason:'matching-active-metadata'};
}
export async function inspectAdminDeployment({config,token,fetcher=fetch,proposedProfiles=false}) {
  const account=config?.account_id;
  if(!namespaceId.test(account||'')||!token)throw Error('Existing Cloudflare account credentials are required');
  const accountPath='/accounts/'+account;
  const request=async path=>{
    try {
      const response=await fetcher(apiOrigin+accountPath+path,{method:'GET',headers:{authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
      if(!response.ok)return null;
      const body=await boundedJson(response);return body?.success===true?body.result:null;
    } catch {return null;}
  };
  const scripts=await request('/workers/scripts');
  const internal=[];const reports=[];
  for(const profile of profiles){
    const settings=await request('/workers/scripts/'+profile.name+'/settings');
    if(!settings)throw Error('Worker settings metadata was not verified');
    const proposed=proposedProfiles?adminDeploymentConfiguration(config,profile.label):config;
    internal.push(settings);const report=compare(proposed,profile,settings);
    const [version,container]=await Promise.all([activeVersion(profile,request),containerState(proposed,profile,settings,request)]);
    const script=Array.isArray(scripts)?scripts.find(script=>script?.id===profile.name):null;
    report.activeVersionMetadata=version?'confirmed':notConfirmed;
    report.sourceAssetAccessGuard=proposed.assets?.run_worker_first===true?'enabled':'missing';
    report.activeResourceMetadataCoverage=version?Object.keys(version.resources).filter(key=>['assets','bindings','script','script_runtime'].includes(key)).sort():[];
    report.assetRouting=assetState(proposed,version);
    report.migrationTag=migrationState(proposed,script,version);
    report.containerApplication=container;
    const reuse=activeContainerMetadataReuse(proposed,profile,settings,version,container);
    report.activeContainerMetadataReusable=reuse.reusable;
    report.activeContainerMetadataReuseReason=reuse.reason;
    report.sourceProfileCompatible=report.bindingProfileCompatible&&report.activeContainerMetadataReusable&&report.sourceAssetAccessGuard==='enabled'&&report.assetRouting==='matches'&&report.migrationTag==='matches'&&container.sourceName==='matches'&&container.namespace==='matches'&&container.schedulingPolicy==='matches'&&container.identityPresent&&container.identityMatchesNamespace==='matches';
    let boundary;
    try {boundary=await fetcher('https://'+profile.host+'/',{method:'GET',redirect:'manual',signal:AbortSignal.timeout(15000)});}catch{}
    let login=false;try{const location=new URL(boundary?.headers.get('location')||'', 'https://'+profile.host);login=[302,303,307,308].includes(boundary?.status)&&location.hostname===expectedLogin;}catch{}
    report.unauthenticatedBoundary=login?'Access redirect observed':[401,403].includes(boundary?.status)?'Request denied':notConfirmed;
    report.remainingChecks=['Protected preview with authenticated owner acceptance'];
    if(!report.activeContainerMetadataReusable)report.remainingChecks.unshift('Active Container image-reference metadata reuse');
    if(report.assetRouting!== 'matches')report.remainingChecks.unshift('Active-version asset routing');
    if(report.migrationTag!== 'matches')report.remainingChecks.unshift('Source migration history parity');
    if(!report.sourceProfileCompatible)report.remainingChecks.unshift('Source profile and existing resource parity');
    reports.push(report);
  }
  const sandboxIds=internal.map(settings=>settings.bindings.find(binding=>binding.name==='Sandbox')?.namespace_id);
  return{comparisonMode:proposedProfiles?'target proposals':'raw source',readOnly:true,privateValuesDisclosed:false,workers:reports,sandboxIsolation:sandboxIds.every(value=>namespaceId.test(value||''))&&new Set(sandboxIds).size===profiles.length?'distinct existing namespaces':notConfirmed,policyCoverage:'Login boundary observed only; Access policy rules and MFA are not inferred. No deploy, configuration, binding, route or domain operation was performed.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{if(process.argv.slice(2).some(arg=>arg!=='--proposed-profiles'))throw Error('Unknown inspection option');const config=JSON.parse(fs.readFileSync(new URL('../wrangler.json',import.meta.url),'utf8'));const result=await inspectAdminDeployment({config,token:process.env.CLOUDFLARE_API_TOKEN,proposedProfiles:process.argv.includes('--proposed-profiles')});console.log(JSON.stringify(result,null,2));}
 catch(error){console.error(error.message==='Existing Cloudflare account credentials are required'?error.message:'Read-only Admin configuration inspection could not complete. No deployment was attempted.');process.exitCode=1;}
}
