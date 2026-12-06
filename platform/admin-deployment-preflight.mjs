import fs from 'node:fs';
import {pathToFileURL} from 'node:url';
const profiles = [
  {name:'adigun-control-preview',host:'admin-preview.hephzibahbehulah.com',label:'preview'},
  {name:'adigun-control',host:'admin.hephzibahbehulah.com',label:'production'}
];
const expectedLogin = 'wispy-salad-ae7d.cloudflareaccess.com';
const state = value => value ? 'matches' : 'different';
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
  const objects=(config.durable_objects?.bindings||[]).map(binding=>({name:binding.name,class:state(byName.get(binding.name)?.class_name===binding.class_name),identityPresent:/^[a-f0-9]{32}$/i.test(byName.get(binding.name)?.namespace_id||'')}));
  const search=byName.get('AI_SEARCH');const namespace=search?.namespace;
  const expectedNamespace=config.ai_search_namespaces?.find(item=>item.binding==='AI_SEARCH')?.namespace;
  const searchState=typeof namespace==='string'?state(namespace===expectedNamespace):'not returned';
  const assets=settings.assets;
  const assetsState=typeof assets?.run_worker_first==='boolean'?state(assets.run_worker_first===config.assets.run_worker_first):'not returned';
  const profileCompatible=!missing.length&&!different.length&&!unrepresented.length&&variables.every(item=>item.state==='matches')&&rates.every(item=>item.namespace==='matches'&&item.policy==='matches')&&objects.every(item=>item.class==='matches'&&item.identityPresent)&&searchState==='matches'&&assetsState==='matches';
  return {worker:profile.name,profile:profile.label,bindingShape:{missingFromLive:missing,typeDifferences:different,notRepresentedInSourceCount:unrepresented.length},variables,rates,durableObjects:objects,aiSearchNamespace:searchState,assetRouting:assetsState,sourceProfileCompatible:profileCompatible,metadataCoverage:{aiSearchPropertyNames:search?Object.keys(search).filter(key=>!['text','value'].includes(key)).sort():[],assetPropertyNames:assets?Object.keys(assets).sort():[]},publicationReady:false,remainingChecks:['Container application identity and migration history','Protected preview with authenticated owner acceptance']};
}
export async function inspectAdminDeployment({config,token,fetcher=fetch}) {
  const account=config?.account_id;
  if(!/^[a-f0-9]{32}$/i.test(account||'')||!token)throw Error('Existing Cloudflare account credentials are required');
  const internal=[];const reports=[];
  for(const profile of profiles){
    const response=await fetcher('https://api.cloudflare.com/client/v4/accounts/'+account+'/workers/scripts/'+profile.name+'/settings',{method:'GET',headers:{authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw Error('Worker settings could not be inspected (HTTP '+response.status+')');
    const body=await response.json();if(body.success!==true)throw Error('Worker settings metadata was not verified');
    internal.push(body.result);const report=compare(config,profile,body.result);
    const boundary=await fetcher('https://'+profile.host+'/',{method:'GET',redirect:'manual',signal:AbortSignal.timeout(15000)});
    let login=false;try{const location=new URL(boundary.headers.get('location')||'', 'https://'+profile.host);login=[302,303,307,308].includes(boundary.status)&&location.hostname===expectedLogin;}catch{}
    report.unauthenticatedBoundary=login?'Access redirect observed':[401,403].includes(boundary.status)?'Request denied':'not confirmed';
    reports.push(report);
  }
  const sandboxIds=internal.map(settings=>settings.bindings.find(binding=>binding.name==='Sandbox')?.namespace_id);
  return{readOnly:true,privateValuesDisclosed:false,workers:reports,sandboxIsolation:sandboxIds.every(value=>/^[a-f0-9]{32}$/i.test(value||''))&&new Set(sandboxIds).size===profiles.length?'distinct existing namespaces':'not confirmed',policyCoverage:'Login boundary observed only; Access policy rules and MFA are not inferred. No deploy, configuration, binding, route or domain operation was performed.'};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const config=JSON.parse(fs.readFileSync(new URL('../wrangler.json',import.meta.url),'utf8'));const result=await inspectAdminDeployment({config,token:process.env.CLOUDFLARE_API_TOKEN});console.log(JSON.stringify(result,null,2));}
 catch(error){console.error(error.message==='Existing Cloudflare account credentials are required'||/^Worker settings could not be inspected \(HTTP \d{3}\)$/.test(error.message)?error.message:'Read-only Admin configuration inspection could not complete. No deployment was attempted.');process.exitCode=1;}
}
