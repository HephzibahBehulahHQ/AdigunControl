import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {inspectAdminDeployment} from './admin-deployment-preflight.mjs';
const config=JSON.parse(fs.readFileSync(new URL('../wrangler.json',import.meta.url),'utf8'));
const hidden='PRIVATE_VALUE_NOT_TO_BE_PRINTED';
const ids={preview:'2'.repeat(32),production:'1'.repeat(32)};
const versionId='a1234567-1234-1234-1234-123456789012';
function settings(name){const prod=name==='adigun-control';return{assets:{run_worker_first:true},bindings:[
 ...Object.entries({...config.vars,ADIGUN_ADMIN_HOST:prod?'admin.hephzibahbehulah.com':'admin-preview.hephzibahbehulah.com'}).filter(([key])=>!prod||key!=='ADIGUN_CLOUDFLARE_ACCOUNT_ID').map(([name,text])=>({name,text,type:'plain_text'})),
 ...config.secrets.required.map(name=>({name,type:'secret_text',text:hidden})),{name:'UNDECLARED_OPTIONAL_SECRET',type:'secret_text',text:hidden},
 {name:'ASSETS',type:'assets'},{name:'AI',type:'ai'},{name:'AI_SEARCH',type:'ai_search_namespace',namespace:'default'},
 ...config.ratelimits.map(rate=>({name:rate.name,type:'ratelimit',namespace_id:rate.namespace_id,simple:rate.simple})),
 ...config.durable_objects.bindings.filter(binding=>!prod||binding.name==='Sandbox').map(binding=>({...binding,type:'durable_object_namespace',namespace_id:(prod?'1':binding.name==='Sandbox'?'2':'3').repeat(32)}))]};}
function fixture(change=()=>{}) {
 const calls=[];
 return {calls,fetcher:async(url,init)=>{
  const parsed=new URL(url);calls.push(url);assert.equal(init.method,'GET');
  if(parsed.hostname==='api.cloudflare.com') {
   assert.equal(init.headers.authorization,'Bearer '+hidden);assert.equal(init.redirect,'error');
   assert.equal(parsed.pathname.split('/')[4],config.account_id);
   let result,kind,name;
   if(parsed.pathname.endsWith('/workers/scripts')) {
    kind='scripts';result=[{id:'adigun-control-preview',migration_tag:config.migrations.at(-1).tag},{id:'adigun-control',migration_tag:config.migrations[0].tag}];
   } else if(parsed.pathname.endsWith('/containers/applications')) {
    kind='containers';const expected=parsed.searchParams.get('name');assert.ok(['adigun-control-preview-sandbox','adigun-control-production-sandbox','adigun-control-sandbox'].includes(expected));
    const prod=expected!=='adigun-control-preview-sandbox';name=prod?'adigun-control':'adigun-control-preview';
    const namespace=ids[prod?'production':'preview'];
    result=expected==='adigun-control-sandbox'?[]:[{id:namespace,name:expected,durable_objects:{namespace_id:namespace},scheduling_policy:'durable_object',configuration:{image:hidden}}];
   } else {
    const match=/\/workers\/scripts\/(adigun-control(?:-preview)?)\/(settings|deployments|versions\/([a-f0-9-]+))$/.exec(parsed.pathname);
    assert.ok(match,'Unexpected provider request');name=match[1];kind=match[2];
    if(kind==='settings')result=settings(name);
    else if(kind==='deployments')result={deployments:[{id:hidden,versions:[{version_id:versionId,percentage:100}]}]};
    else {assert.equal(match[3],versionId);kind='version';result={id:versionId,resources:{bindings:[{name:'Sandbox',class_name:'Sandbox',type:'durable_object_namespace',namespace_id:ids[name==='adigun-control'?'production':'preview']}],assets:{config:{run_worker_first:true}},script_runtime:{migration_tag:name==='adigun-control'?config.migrations[0].tag:config.migrations.at(-1).tag,containers:[{name:name==='adigun-control'?'adigun-control-production-sandbox':'adigun-control-preview-sandbox',class_name:'Sandbox',images:{sandbox:hidden}}]}},metadata:{author_email:hidden}};}
   }
   const override=change(result,kind,name,url);
   if(override instanceof Response)return override;
   return Response.json({success:true,result});
  }
  assert.match(url,/^https:\/\/admin(?:-preview)?\.hephzibahbehulah\.com\/$/);assert.equal(init.headers,undefined);
  return new Response(null,{status:302,headers:{location:'https://wispy-salad-ae7d.cloudflareaccess.com/cdn-cgi/access/login?token='+hidden}});
 }};
}
function redacted(result) {
 const output=JSON.stringify(result);
 for(const value of [hidden,config.account_id,...Object.values(ids),'3'.repeat(32),versionId,...config.migrations.map(value=>value.tag),'info','json'])assert.ok(!output.includes(value),'Private or raw resource value disclosed');
 return output;
}
test('fixed GET-only preflight confirms active preview resources and retains explicit production drift',async()=>{
 const f=fixture();const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});
 assert.equal(f.calls.length,12);assert.equal(result.readOnly,true);
 const [preview,production]=result.workers;
 assert.equal(preview.sourceProfileCompatible,true);assert.equal(preview.activeContainerMetadataReusable,true);assert.equal(preview.assetRouting,'matches');assert.equal(preview.activeVersionMetadata,'confirmed');assert.equal(preview.sourceAssetAccessGuard,'enabled');assert.equal(preview.migrationTag,'matches');
 assert.deepEqual(preview.containerApplication,{sourceName:'matches',workerDerivedNameMatches:true,namespace:'matches',schedulingPolicy:'matches',identityPresent:true,identityMatchesNamespace:'matches'});
 assert.equal(production.sourceProfileCompatible,false);assert.equal(production.migrationTag,'different');
 assert.ok(production.bindingShape.missingFromLive.includes('ADMIN_APPROVALS'));assert.equal(result.sandboxIsolation,'distinct existing namespaces');assert.ok(result.workers.every(worker=>worker.publicationReady===false));redacted(result);
});
test('settings asset defaults cannot confirm missing active-version routing metadata',async()=>{
 const f=fixture((body,kind)=>{if(kind==='version'){delete body.resources.assets;}if(kind==='settings'){body.bindings.find(binding=>binding.name==='AI_SEARCH').namespace=undefined;body.bindings.find(binding=>binding.name==='SANDBOX_LOG_LEVEL').text=hidden;}});
 const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});assert.equal(result.workers[0].sourceProfileCompatible,false);assert.equal(result.workers[0].assetRouting,'not confirmed');assert.equal(result.workers[0].aiSearchNamespace,'not returned');redacted(result);
});
test('unknown version UUID and split traffic never trigger an arbitrary version request',async()=>{
 for(const versions of [[{version_id:'../../secret?token='+hidden,percentage:100}],[{version_id:versionId,percentage:50},{version_id:versionId,percentage:50}]]) {
  const f=fixture((body,kind)=>{if(kind==='deployments')body.deployments[0].versions=versions;});
  const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});assert.ok(result.workers.every(worker=>worker.activeVersionMetadata==='not confirmed'&&worker.assetRouting==='not confirmed'));assert.ok(!f.calls.some(url=>url.includes('/versions/')));redacted(result);
 }
});
test('denied optional metadata stays unconfirmed without disclosing provider errors',async()=>{
 const f=fixture((body,kind)=>['scripts','containers','deployments'].includes(kind)?new Response(hidden,{status:403}):undefined);
 const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});assert.ok(result.workers.every(worker=>!worker.sourceProfileCompatible&&worker.migrationTag==='not confirmed'&&worker.containerApplication.namespace==='not confirmed'));redacted(result);
});
test('migration must be observed and agree with the source rather than inferred from binding presence',async()=>{
 const f=fixture((body,kind)=>{if(kind==='scripts')body.forEach(script=>delete script.migration_tag);if(kind==='version')delete body.resources.script_runtime.migration_tag;});
 const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});assert.equal(result.workers[0].bindingProfileCompatible,true);assert.equal(result.workers[0].migrationTag,'not confirmed');assert.equal(result.workers[0].sourceProfileCompatible,false);
 const mismatch=fixture((body,kind)=>{if(kind==='scripts')body[0].migration_tag=hidden;});
 const conflicting=await inspectAdminDeployment({config,token:hidden,fetcher:mismatch.fetcher});assert.equal(conflicting.workers[0].migrationTag,'different');redacted(conflicting);
});
test('container namespace, identity, exact source name and policy must all agree',async()=>{
 for(const mutate of [body=>{body[0].name=hidden;},body=>{body[0].durable_objects.namespace_id='9'.repeat(32);},body=>{body[0].scheduling_policy='default';},body=>{body[0].id=versionId;}]) {
  const f=fixture((body,kind)=>{if(kind==='containers'&&body.length)mutate(body);});
  const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});assert.equal(result.workers[0].sourceProfileCompatible,false);redacted(result);
 }
});
test('known Worker-derived container variant is reported only as comparison states',async()=>{
 const f=fixture((body,kind,name)=>{if(kind==='containers'&&name==='adigun-control'){body.splice(0,body.length,{id:ids.production,name:'adigun-control-sandbox',durable_objects:{namespace_id:ids.production},scheduling_policy:'durable_object'});}});
 const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});assert.equal(result.workers[1].containerApplication.sourceName,'different');assert.equal(result.workers[1].containerApplication.workerDerivedNameMatches,true);assert.equal(result.workers[1].sourceProfileCompatible,false);redacted(result);
});
test('active version identity and oversized metadata fail closed',async()=>{
 for(const change of [(body,kind)=>{if(kind==='version')body.id='invalid';},(body,kind)=>kind==='version'?new Response(JSON.stringify({success:true,result:hidden.repeat(40000)}),{headers:{'content-type':'application/json'}}):undefined]) {
  const f=fixture(change);const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});assert.equal(result.workers[0].activeVersionMetadata,'not confirmed');assert.equal(result.workers[0].assetRouting,'not confirmed');redacted(result);
 }
});
test('source run-worker-first protection must be explicitly true even when remote matches false',async()=>{
 const source=structuredClone(config);source.assets.run_worker_first=false;
 const f=fixture((body,kind)=>{if(kind==='version')body.resources.assets.config.run_worker_first=false;});
 const result=await inspectAdminDeployment({config:source,token:hidden,fetcher:f.fetcher});assert.equal(result.workers[0].assetRouting,'matches');assert.equal(result.workers[0].sourceAssetAccessGuard,'missing');assert.equal(result.workers[0].sourceProfileCompatible,false);
});
test('missing credentials and required provider failures expose no response body',async()=>{
 let called=false;await assert.rejects(inspectAdminDeployment({config,fetcher:()=>{called=true;}}),/credentials/);assert.equal(called,false);
 await assert.rejects(inspectAdminDeployment({config,token:hidden,fetcher:async()=>new Response(hidden,{status:403})}),/Worker settings metadata was not verified/);
});

test('target proposals preserve separate profiles without converting absent asset evidence to readiness',async()=>{
 const f=fixture((result,kind)=>{if(kind==='version')delete result.resources.assets;});
 const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher,proposedProfiles:true});
 assert.equal(result.comparisonMode,'target proposals');assert.equal(f.calls.length,12);
 for(const worker of result.workers){assert.equal(worker.bindingProfileCompatible,true);assert.equal(worker.migrationTag,'matches');assert.equal(worker.assetRouting,'not confirmed');assert.equal(worker.sourceProfileCompatible,false);assert.equal(worker.publicationReady,false);}
 redacted(result);
});

test('proposed Container reuse is confirmed only for exact active metadata and observed namespace',async()=>{
 const f=fixture();const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher,proposedProfiles:true});
 for(const worker of result.workers){assert.equal(worker.activeContainerMetadataReusable,true);assert.equal(worker.activeContainerMetadataReuseReason,'matching-active-metadata');assert.equal(worker.publicationReady,false);}
 redacted(result);
});
test('missing, malformed or changed active Container references never become reusable',async()=>{
 const changes=[
  body=>{delete body.resources.script_runtime.containers;},
  body=>{body.resources.script_runtime.containers=[];},
  body=>{body.resources.script_runtime.containers.push(structuredClone(body.resources.script_runtime.containers[0]));},
  body=>{body.resources.script_runtime.containers[0].name='unreviewed-app';},
  body=>{body.resources.script_runtime.containers[0].class_name='UnrelatedClass';},
  body=>{delete body.resources.script_runtime.containers[0].images;},
  body=>{body.resources.script_runtime.containers[0].images={other:hidden};},
  body=>{body.resources.script_runtime.containers[0].images.sandbox='';},
  body=>{body.resources.script_runtime.containers[0].images.sandbox='untrusted reference';},
  body=>{body.resources.script_runtime.containers[0].images.sandbox=hidden.repeat(200);},
  body=>{body.resources.bindings[0].namespace_id='9'.repeat(32);},
  body=>{body.resources.bindings[0].script_name='another-worker';},
  body=>{delete body.resources.bindings;},
  body=>{body.resources.bindings.push(structuredClone(body.resources.bindings[0]));}
 ];
 for(const change of changes){const f=fixture((body,kind)=>{if(kind==='version')change(body);});const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher,proposedProfiles:true});for(const worker of result.workers){assert.equal(worker.activeContainerMetadataReusable,false);assert.equal(worker.sourceProfileCompatible,false);assert.equal(worker.publicationReady,false);}redacted(result);}
});
