import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {publishAdminPreview,comparePreviewSnapshots} from './admin-preview-release.mjs';
const base=JSON.parse(await fs.readFile(new URL('../wrangler.json',import.meta.url),'utf8'));
const config=structuredClone(base);config.account_id='a'.repeat(32);config.vars.ADIGUN_CLOUDFLARE_ACCOUNT_ID=config.account_id;
const sha='b'.repeat(40),hidden='PRIVATE_PROVIDER_VALUE_NOT_TO_BE_PRINTED';
const preview='adigun-control-preview',production='adigun-control';
const oldPreview='11111111-1111-1111-1111-111111111111',newPreview='22222222-2222-2222-2222-222222222222',prodVersion='33333333-3333-3333-3333-333333333333';
const namespace={preview:'c'.repeat(32),production:'d'.repeat(32)};
function preflight(){return {readOnly:true,privateValuesDisclosed:false,comparisonMode:'target proposals',sandboxIsolation:'distinct existing namespaces',workers:[{worker:preview,profile:'preview',bindingProfileCompatible:true,migrationTag:'matches',activeContainerMetadataReusable:true,sourceAssetAccessGuard:'enabled',unauthenticatedBoundary:'Access redirect observed',assetRouting:'not confirmed',publicationReady:false}]};}
async function fixture(t,{change=()=>{},inspect=async()=>preflight()}={}) {
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'admin-preview-test-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const root=path.join(directory,'repo'),temp=path.join(directory,'private'),tool=path.join(directory,'tools/node_modules/wrangler');
 await fs.mkdir(path.join(root,'dist-admin/_hb'),{recursive:true});await fs.mkdir(temp,{recursive:true});await fs.mkdir(path.join(tool,'bin'),{recursive:true});
 await fs.writeFile(path.join(tool,'package.json'),JSON.stringify({name:'wrangler',version:'4.158.0'}));await fs.writeFile(path.join(root,'dist-admin/_hb/status-build.json'),JSON.stringify({commitHash:sha}));
 const state={deployed:false,mainChecks:0,calls:[],commands:[]};
 const fetcher=async(input,init)=>{
  const url=new URL(input);state.calls.push({url,method:init.method,headers:init.headers});assert.equal(init.method,'GET');
  if(url.hostname==='api.github.com'){
   state.mainChecks++;assert.equal(init.headers.authorization,'Bearer '+hidden);assert.equal(url.pathname,'/repos/HephzibahBehulahHQ/AdigunControl/branches/main');
   const payload={commit:{sha}};const response=change(payload,'main',state);return response||Response.json(payload);
  }
  if(url.hostname.startsWith('admin')) {
   assert.equal(init.headers,undefined);assert.equal(init.redirect,'manual');const response=change({},'access',state);
   return response||new Response(null,{status:302,headers:{location:'https://wispy-salad-ae7d.cloudflareaccess.com/login?private='+hidden}});
  }
  assert.equal(url.hostname,'api.cloudflare.com');assert.equal(init.headers.authorization,'Bearer '+hidden);assert.equal(init.redirect,'error');
  let payload,kind,worker;
  if(url.pathname.endsWith('/workers/domains')){kind='domains';payload=[{id:'domain-preview-private',hostname:'admin-preview.hephzibahbehulah.com',service:preview,environment:'production'},{id:'domain-production-private',hostname:'admin.hephzibahbehulah.com',service:production,environment:'production'}];}
  else if(url.pathname==='/client/v4/zones'){kind='zones';payload=[{name:'hephzibahbehulah.com',id:'f'.repeat(32),account:{id:config.account_id}}];}
  else if(url.pathname.endsWith('/workers/routes')){kind='routes';payload=[];}
  else if(url.pathname.endsWith('/containers/applications')) {
   kind='applications';const name=url.searchParams.get('name');worker=name==='adigun-control-preview-sandbox'?preview:production;
   const id=namespace[worker===preview?'preview':'production'];payload=[{id,name,durable_objects:{namespace_id:id},scheduling_policy:'durable_object',configuration:{image:hidden}}];
  } else {
   const match=/\/workers\/scripts\/(adigun-control(?:-preview)?)\/(settings|subdomain|deployments|versions\/([a-f0-9-]+))$/.exec(url.pathname);assert.ok(match,'Unexpected fixed provider path');worker=match[1];kind=match[2];
   const id=namespace[worker===preview?'preview':'production'];const version=worker===production?prodVersion:state.deployed?newPreview:oldPreview;
   if(kind==='settings')payload={bindings:[{name:'ASSETS',type:'assets'},{name:'AI',type:'ai'},{name:'AI_SEARCH',type:'ai_search_namespace',namespace:'default'},{name:'Sandbox',type:'durable_object_namespace',class_name:'Sandbox',namespace_id:id},{name:'GITHUB_TOKEN',type:'secret_text',text:hidden},{name:'PRIVATE_VARIABLE',type:'plain_text',text:hidden},{name:'API_LIMITER',type:'ratelimit',namespace_id:'fake-private',simple:{limit:30,period:60}}]};
   if(kind==='subdomain')payload={enabled:false,previews_enabled:false};
   if(kind==='deployments')payload={deployments:[{id:hidden,versions:[{version_id:version,percentage:100}]}]};
   if(kind.startsWith('versions/')){assert.equal(match[3],version);kind='version';payload={id:version,annotations:{'workers/tag':worker===preview&&state.deployed?sha:'previous-private-tag'},resources:{bindings:[{name:'Sandbox',type:'durable_object_namespace',class_name:'Sandbox',namespace_id:id}],script_runtime:{containers:[{name:worker===preview?'adigun-control-preview-sandbox':'adigun-control-production-sandbox',class_name:'Sandbox',images:{sandbox:hidden}}]}}};}
  }
  const response=change(payload,kind,state,worker);return response||Response.json({success:true,result:payload});
 };
 const run=async command=>{
  state.commands.push(command);assert.equal(command.command,process.execPath);assert.equal(command.env.CLOUDFLARE_API_TOKEN,hidden);
  assert.ok(command.logPath.startsWith(temp));assert.ok(command.env.WRANGLER_LOG_PATH.startsWith(temp));assert.ok(!command.args.includes('--route'));assert.ok(!command.args.includes('--domain'));
  await fs.writeFile(command.logPath,hidden,{mode:0o600});
  if(!command.args.includes('--dry-run'))state.deployed=true;
 };
 return {state,root,temp,tool,options:{config,sha,ref:'refs/heads/main',repositoryName:'HephzibahBehulahHQ/AdigunControl',confirmation:'DEPLOY ADMIN PREVIEW',token:hidden,githubToken:hidden,rootDir:root,tempRoot:temp,wranglerCli:path.join(tool,'bin/wrangler.js'),fetcher,run,inspect,sleep:async()=>{}}};
}
test('manual preview release uses exact no-container-build arguments and verifies unchanged private resources',async t=>{
 const f=await fixture(t);const result=await publishAdminPreview(f.options);
 assert.equal(f.state.commands.length,2);assert.equal(f.state.mainChecks,3);
 const [dry,deploy]=f.state.commands;const expected=[f.options.wranglerCli,'deploy','--config',dry.args[3],'--containers-rollout=none','--no-autoconfig','--tag',sha];
 assert.deepEqual(deploy.args,expected);assert.deepEqual(dry.args.slice(0,8),expected);assert.equal(dry.args[8],'--dry-run');assert.equal(dry.args[9],'--outdir');
 const generated=JSON.parse(await fs.readFile(dry.args[3],'utf8'));assert.equal(generated.name,preview);assert.equal(generated.vars.ADIGUN_ADMIN_HOST,'admin-preview.hephzibahbehulah.com');assert.deepEqual(generated.routes,[]);assert.equal(generated.workers_dev,false);assert.equal(generated.preview_urls,false);assert.equal(generated.assets.run_worker_first,true);
 assert.equal(generated.main,path.join(f.root,base.main));assert.equal(generated.assets.directory,path.join(f.root,base.assets.directory));assert.equal(generated.containers[0].images.sandbox.dockerfile,path.join(f.root,'Dockerfile'));
 assert.equal((await fs.stat(dry.args[3])).mode&0o777,0o600);assert.equal((await fs.stat(path.dirname(dry.args[3]))).mode&0o777,0o700);
 assert.equal(result.previewActivated,true);assert.equal(result.containerApplicationConfigurationCompared,true);assert.equal(result.containerReferencesPreserved,true);assert.equal(result.existingResourcesPreserved,undefined);assert.equal(result.productionPublished,false);assert.equal(result.publicationReady,false);assert.equal(result.authenticatedOwnerAcceptance,'required');
 for(const value of [hidden,...Object.values(namespace),config.account_id,oldPreview,newPreview,prodVersion])assert.ok(!JSON.stringify(result).includes(value));
 assert.ok(f.state.calls.some(call=>call.url.pathname==='/admin/tools/'));assert.ok(f.state.calls.every(call=>call.method==='GET'));
});
test('wrong ref, repository or confirmation is rejected before any source/provider/CLI action',async t=>{
 for(const changed of [{ref:'refs/heads/feature'},{repositoryName:'Other/Repo'},{confirmation:'DEPLOY PRODUCTION'},{sha:'invalid'}]) {
  const f=await fixture(t);await assert.rejects(publishAdminPreview({...f.options,...changed}),error=>error.code==='RELEASE_CONTEXT_REJECTED');assert.equal(f.state.calls.length,0);assert.equal(f.state.commands.length,0);
 }
});
test('stale main commit blocks both initial and pre-activation checks without rerunning a deployment',async t=>{
 for(const check of [1,2,3]) {
  const f=await fixture(t,{change:(body,kind,state)=>{if(kind==='main'&&state.mainChecks===check)body.commit.sha='e'.repeat(40);}});
  await assert.rejects(publishAdminPreview(f.options),error=>error.code==='SOURCE_IS_NOT_CURRENT_MAIN'&&error.activationAttempted===false);assert.equal(f.state.commands.length,check>1?1:0);assert.equal(f.state.deployed,false);
 }
});
test('missing positive preflight evidence never becomes a preview write',async t=>{
 for(const alter of [r=>{r.workers[0].activeContainerMetadataReusable=false;},r=>{r.workers[0].sourceAssetAccessGuard='missing';},r=>{r.workers[0].migrationTag='not confirmed';},r=>{r.workers[0].assetRouting='different';},r=>{r.sandboxIsolation='not confirmed';},r=>{delete r.privateValuesDisclosed;},r=>{delete r.workers[0].assetRouting;},r=>{r.workers.push(structuredClone(r.workers[0]));}]) {
  const f=await fixture(t,{inspect:async()=>{const r=preflight();alter(r);return r;}});await assert.rejects(publishAdminPreview(f.options));assert.equal(f.state.commands.length,0);
 }
});
test('denied metadata, incomplete domains, public preview flags and missing Container metadata stop before dry-run',async t=>{
 for(const mutate of [(body,kind)=>kind==='zones'?new Response(hidden,{status:403}):undefined,(body,kind)=>{if(kind==='domains')body.pop();},(body,kind)=>{if(kind==='subdomain')delete body.previews_enabled;},(body,kind)=>{if(kind==='version')delete body.resources.script_runtime.containers;},(body,kind)=>{if(kind==='version')delete body.resources.bindings;},(body,kind)=>{if(kind==='version')delete body.resources.script_runtime.containers[0].images;},(body,kind)=>{if(kind==='applications')delete body[0].configuration;},(body,kind)=>{if(kind==='applications')body[0].configuration=null;}]) {
  const f=await fixture(t,{change:mutate});await assert.rejects(publishAdminPreview(f.options),error=>!error.message.includes(hidden));assert.equal(f.state.commands.length,0);
 }
});
test('resource drift during the local dry-run prevents activation',async t=>{
 const f=await fixture(t,{change:(body,kind,state)=>{if(kind==='settings'&&state.commands.length===1)body.bindings.find(binding=>binding.name==='PRIVATE_VARIABLE').text='different-private-value';}});
 await assert.rejects(publishAdminPreview(f.options),error=>error.code==='EXISTING_RESOURCE_DRIFT');assert.equal(f.state.commands.length,1);assert.equal(f.state.deployed,false);
});
test('post-activation identity, namespace, policy, image or domain drift fails verification without another deploy',async t=>{
 const changes=[(body,kind)=>{if(kind==='settings')body.bindings.find(binding=>binding.name==='PRIVATE_VARIABLE').text='changed';},(body,kind)=>{if(kind==='version')body.resources.script_runtime.containers[0].images.sandbox='changed';},(body,kind)=>{if(kind==='domains')body[0].id='changed';},(body,kind)=>{if(kind==='applications')body[0].configuration.image='changed';}];
 for(const mutate of changes){const f=await fixture(t,{change:(body,kind,state,worker)=>{if(state.deployed)mutate(body,kind,state,worker);}});await assert.rejects(publishAdminPreview(f.options),error=>!error.message.includes(hidden));assert.equal(f.state.commands.length,2);}
});
test('wrong release tag or changed production active version is never verified',async t=>{
 const f=await fixture(t,{change:(body,kind,state,worker)=>{if(kind==='version'&&state.deployed&&worker===preview)body.annotations['workers/tag']='incorrect';}});
 await assert.rejects(publishAdminPreview(f.options),error=>error.code==='PREVIEW_RELEASE_NOT_VERIFIED');assert.equal(f.state.commands.length,2);
 const g=await fixture(t,{change:(body,kind,state,worker)=>{if(kind==='deployments'&&state.deployed&&worker===production)body.deployments[0].versions[0].version_id=newPreview;if(kind==='version'&&state.deployed&&worker===production)body.id=newPreview;}});
 await assert.rejects(publishAdminPreview(g.options));assert.equal(g.state.commands.length,2);
});
test('protected-path verification never forwards credentials or publishes a provider redirect',async t=>{
 const f=await fixture(t,{change:(body,kind,state)=>kind==='access'&&state.deployed?new Response(hidden,{status:200}):undefined});
 await assert.rejects(publishAdminPreview(f.options),error=>error.code==='ACCESS_BOUNDARY_UNCONFIRMED'&&!error.message.includes(hidden));assert.equal(f.state.commands.length,2);
});
test('unexpected raw network and CLI errors do not become printable provider details',async t=>{
 const f=await fixture(t);await assert.rejects(publishAdminPreview({...f.options,fetcher:async()=>{throw Object.assign(new Error(hidden),{code:hidden});}}),error=>error.code==='SOURCE_VERIFICATION_UNAVAILABLE'&&!error.message.includes(hidden));
});
test('snapshot comparison keeps production and namespace identities separate from preview activation',()=>{
 const state={domains:[],routes:[],workers:{[preview]:{versionId:oldPreview,bindings:[],subdomain:{enabled:false},containers:[],application:{}},[production]:{versionId:prodVersion,bindings:[],subdomain:{enabled:false},containers:[],application:{}}}};
 const after=structuredClone(state);after.workers[preview].versionId=newPreview;after.workers[preview].tag=sha;comparePreviewSnapshots(state,after,sha,{activation:true});
 after.workers[production].versionId=newPreview;assert.throws(()=>comparePreviewSnapshots(state,after,sha,{activation:true}),error=>error.code==='UNEXPECTED_VERSION_DRIFT');
});

test('dry-run failure is distinct from an unconfirmed activation and never causes an automatic CLI retry',async t=>{
 for(const duringActivation of [false,true]) {
  const f=await fixture(t);let commands=0;
  await assert.rejects(publishAdminPreview({...f.options,run:async command=>{commands++;if(duringActivation&&command.args.includes('--dry-run'))return;throw new Error(hidden);}}),error=>error.code===(duringActivation?'PREVIEW_ACTIVATION_UNCONFIRMED':'LOCAL_DRY_RUN_FAILED')&&error.activationAttempted===duringActivation&&!error.message.includes(hidden));
  assert.equal(commands,duringActivation?2:1);
 }
});

test('an already-active source tag prevents a blind repeated activation',async t=>{
 const f=await fixture(t,{change:(body,kind,state,worker)=>{if(kind==='version'&&worker===preview)body.annotations['workers/tag']=sha;}});
 await assert.rejects(publishAdminPreview(f.options),error=>error.code==='PREVIEW_SOURCE_ALREADY_ACTIVE'&&error.activationAttempted===false);assert.equal(f.state.commands.length,0);
});
