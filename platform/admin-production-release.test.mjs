import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {publishAdminProduction,compareProductionSnapshots} from './admin-production-release.mjs';
const base=JSON.parse(await fs.readFile(new URL('../wrangler.json',import.meta.url),'utf8'));
const config=structuredClone(base);config.account_id='a'.repeat(32);config.vars.ADIGUN_CLOUDFLARE_ACCOUNT_ID=config.account_id;
const sourceSha='b'.repeat(40),controllerSha='c'.repeat(40),hidden='PRIVATE_PROVIDER_VALUE_NOT_TO_BE_PRINTED';
const preview='adigun-control-preview',production='adigun-control';
const previewVersion='11111111-1111-1111-1111-111111111111',oldProduction='22222222-2222-2222-2222-222222222222',newProduction='33333333-3333-3333-3333-333333333333';
const namespaces={preview:'d'.repeat(32),production:'e'.repeat(32)};
function preflight(){return {readOnly:true,privateValuesDisclosed:false,comparisonMode:'target proposals',sandboxIsolation:'distinct existing namespaces',workers:[[preview,'preview'],[production,'production']].map(([worker,profile])=>({worker,profile,bindingProfileCompatible:true,migrationTag:'matches',activeContainerMetadataReusable:true,sourceAssetAccessGuard:'enabled',unauthenticatedBoundary:'Access redirect observed',assetRouting:'not confirmed'}))};}
async function fixture(t,{change=()=>{},inspect=async()=>preflight()}={}){
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'admin-production-test-'));t.after(()=>fs.rm(directory,{recursive:true,force:true}));
 const sourceRoot=path.join(directory,'accepted'),tempRoot=path.join(directory,'private'),tool=path.join(directory,'tools/node_modules/wrangler');
 await fs.mkdir(path.join(sourceRoot,'platform'),{recursive:true});await fs.writeFile(path.join(sourceRoot,'platform/source.test.mjs'),'');await fs.mkdir(tempRoot);await fs.mkdir(path.join(tool,'bin'),{recursive:true});await fs.writeFile(path.join(tool,'package.json'),JSON.stringify({name:'wrangler',version:'4.158.0'}));
 const state={deployed:false,mainChecks:0,calls:[],commands:[]};
 const fetcher=async(input,init)=>{
  const url=new URL(input);state.calls.push({url,method:init.method,headers:init.headers});assert.equal(init.method,'GET');
  if(url.hostname==='api.github.com'){
   state.mainChecks++;assert.equal(init.headers.authorization,'Bearer '+hidden);assert.equal(url.pathname,'/repos/HephzibahBehulahHQ/AdigunControl/branches/main');const body={commit:{sha:controllerSha}};return change(body,'main',state)||Response.json(body);
  }
  if(url.hostname.startsWith('admin')){assert.equal(init.headers,undefined);assert.equal(init.redirect,'manual');return change({},'access',state,url.hostname)||new Response(null,{status:302,headers:{location:'https://wispy-salad-ae7d.cloudflareaccess.com/login?private='+hidden}});}
  assert.equal(url.hostname,'api.cloudflare.com');assert.equal(init.headers.authorization,'Bearer '+hidden);assert.equal(init.redirect,'error');
  let body,kind,worker;
  if(url.pathname.endsWith('/workers/domains')){kind='domains';body=[{id:'domain-preview-private',hostname:'admin-preview.hephzibahbehulah.com',service:preview,environment:'production'},{id:'domain-production-private',hostname:'admin.hephzibahbehulah.com',service:production,environment:'production'}];}
  else if(url.pathname==='/client/v4/zones'){kind='zones';body=[{name:'hephzibahbehulah.com',id:'f'.repeat(32),account:{id:config.account_id}}];}
  else if(url.pathname.endsWith('/workers/routes')){kind='routes';body=[];}
  else if(url.pathname.endsWith('/containers/applications')){kind='applications';const name=url.searchParams.get('name');worker=name==='adigun-control-preview-sandbox'?preview:production;const id=namespaces[worker===preview?'preview':'production'];body=[{id,name,durable_objects:{namespace_id:id},scheduling_policy:'durable_object',configuration:{image:hidden,resources:{cpu:1}}}];}
  else{
   const match=/\/workers\/scripts\/(adigun-control(?:-preview)?)\/(settings|subdomain|deployments|versions\/([a-f0-9-]+))$/.exec(url.pathname);assert.ok(match,'Unexpected provider target');worker=match[1];kind=match[2];
   const id=namespaces[worker===preview?'preview':'production'];const version=worker===preview?previewVersion:state.deployed?newProduction:oldProduction;
   if(kind==='settings')body={bindings:[{name:'ASSETS',type:'assets'},{name:'AI',type:'ai'},{name:'AI_SEARCH',type:'ai_search_namespace',namespace:'default'},{name:'Sandbox',type:'durable_object_namespace',class_name:'Sandbox',namespace_id:id},{name:'GITHUB_TOKEN',type:'secret_text',text:hidden},{name:'PRIVATE_VARIABLE',type:'plain_text',text:hidden},{name:'API_LIMITER',type:'ratelimit',namespace_id:'fake-private',simple:{limit:30,period:60}},...(worker===preview?[{name:'ADMIN_APPROVALS',type:'durable_object_namespace',class_name:'AdminApprovalLedger',namespace_id:'9'.repeat(32)}]:[])]};
   if(kind==='subdomain')body={enabled:false,previews_enabled:false};
   if(kind==='deployments')body={deployments:[{id:hidden,versions:[{version_id:version,percentage:100}]}]};
   if(kind.startsWith('versions/')){assert.equal(match[3],version);kind='version';body={id:version,annotations:{'workers/tag':worker===preview||state.deployed?sourceSha:'old-private-tag'},resources:{bindings:[{name:'Sandbox',type:'durable_object_namespace',class_name:'Sandbox',namespace_id:id}],script_runtime:{containers:[{name:worker===preview?'adigun-control-preview-sandbox':'adigun-control-production-sandbox',class_name:'Sandbox',images:{sandbox:hidden}}]}}};}
  }
  return change(body,kind,state,worker)||Response.json({success:true,result:body});
 };
 const run=async command=>{
  state.commands.push(command);assert.ok(command.logPath.startsWith(tempRoot));
  if(command.command==='git'){assert.deepEqual(command.args,['rev-parse','HEAD']);await fs.writeFile(command.logPath,sourceSha);return;}
  assert.equal(command.command,process.execPath);
  if(command.args[0]==='--test'||command.args[0]==='platform/build.mjs'){
   assert.equal(command.env.CLOUDFLARE_API_TOKEN,undefined);assert.equal(command.env.GITHUB_TOKEN,undefined);assert.equal(command.env.GITHUB_SHA,sourceSha);
   if(command.args[0]==='platform/build.mjs'){await fs.mkdir(path.join(sourceRoot,'dist-admin/_hb'),{recursive:true});await fs.writeFile(path.join(sourceRoot,'dist-admin/_hb/status-build.json'),JSON.stringify({commitHash:sourceSha}));}
   await fs.writeFile(command.logPath,hidden,{mode:0o600});return;
  }
  assert.equal(command.env.CLOUDFLARE_API_TOKEN,hidden);assert.ok(!command.args.includes('--route'));assert.ok(!command.args.includes('--domain'));assert.ok(!command.args.includes('versions'));
  await fs.writeFile(command.logPath,hidden,{mode:0o600});if(!command.args.includes('--dry-run'))state.deployed=true;
 };
 return {state,options:{config,controllerSha,sourceSha,ref:'refs/heads/main',repositoryName:'HephzibahBehulahHQ/AdigunControl',confirmation:'DEPLOY ADMIN PRODUCTION',token:hidden,githubToken:hidden,sourceRoot,tempRoot,wranglerCli:path.join(tool,'bin/wrangler.js'),fetcher,run,inspect,sleep:async()=>{}}};
}
const cliCalls=f=>f.state.commands.filter(command=>command.args[0]===f.options.wranglerCli);
test('production controller deploys only exact active preview source with independent controller identity',async t=>{
 const f=await fixture(t);const result=await publishAdminProduction(f.options);assert.equal(f.state.mainChecks,3);assert.equal(f.state.commands.length,5);
 const [dry,deploy]=cliCalls(f);const expected=[f.options.wranglerCli,'deploy','--config',dry.args[3],'--containers-rollout=none','--no-autoconfig','--tag',sourceSha];assert.deepEqual(deploy.args,expected);assert.deepEqual(dry.args.slice(0,8),expected);assert.equal(dry.args[8],'--dry-run');
 const generated=JSON.parse(await fs.readFile(dry.args[3],'utf8'));assert.equal(generated.name,production);assert.equal(generated.main,path.join(f.options.sourceRoot,'backend/workers/worker-admin-production.mjs'));assert.deepEqual(generated.routes,[]);assert.equal(generated.workers_dev,false);assert.equal(generated.preview_urls,false);
 assert.equal(generated.vars.ADIGUN_CLOUDFLARE_ACCOUNT_ID,undefined);assert.deepEqual(generated.durable_objects.bindings,[{class_name:'Sandbox',name:'Sandbox'}]);assert.equal(generated.migrations.length,1);assert.doesNotMatch(JSON.stringify(generated),/AdminApprovalLedger|ADMIN_APPROVALS/);
 assert.equal((await fs.stat(dry.args[3])).mode&0o777,0o600);assert.equal(result.sourceCommit,sourceSha);assert.equal(result.controllerCommit,controllerSha);assert.equal(result.productionPublished,true);assert.equal(result.previewUnchanged,true);assert.equal(result.authenticatedOwnerAcceptance,'required');assert.equal(result.publicationReady,false);
 for(const value of [hidden,...Object.values(namespaces),config.account_id,previewVersion,newProduction,oldProduction])assert.ok(!JSON.stringify(result).includes(value));
 assert.ok(f.state.calls.some(call=>call.url.hostname==='admin.hephzibahbehulah.com'&&call.url.pathname==='/admin/tools/'));assert.ok(f.state.calls.every(call=>call.method==='GET'));
});
test('ref/repository/literal/source checks stop before provider access or subprocesses',async t=>{
 for(const patch of [{ref:'refs/heads/work'},{repositoryName:'Other/Repo'},{confirmation:'DEPLOY ADMIN PREVIEW'},{sourceSha:'main'},{controllerSha:'invalid'}]){const f=await fixture(t);await assert.rejects(publishAdminProduction({...f.options,...patch}),e=>e.code==='RELEASE_CONTEXT_REJECTED'&&!e.activationAttempted);assert.equal(f.state.calls.length,0);assert.equal(f.state.commands.length,0);}
});
test('source must match active preview tag before any source execution',async t=>{
 const f=await fixture(t,{change:(body,kind,state,worker)=>{if(kind==='version'&&worker===preview)body.annotations['workers/tag']='a'.repeat(40);}});await assert.rejects(publishAdminProduction(f.options),e=>e.code==='SOURCE_IS_NOT_ACTIVE_PREVIEW'&&!e.activationAttempted);assert.equal(f.state.commands.length,0);
 const g=await fixture(t);await assert.rejects(publishAdminProduction({...g.options,run:async command=>{if(command.command==='git'){await fs.writeFile(command.logPath,'f'.repeat(40));return;}assert.fail('Unverified source executed');}}),e=>e.code==='SOURCE_CHECKOUT_UNCONFIRMED'&&!e.activationAttempted);
});
test('stale controller is checked again immediately before activation',async t=>{
 for(const check of [1,2,3]){const f=await fixture(t,{change:(body,kind,state)=>{if(kind==='main'&&state.mainChecks===check)body.commit.sha='f'.repeat(40);}});await assert.rejects(publishAdminProduction(f.options),e=>e.code==='SOURCE_IS_NOT_CURRENT_MAIN'&&!e.activationAttempted);assert.equal(f.state.deployed,false);assert.equal(cliCalls(f).length,check===1?0:1);}
});
test('production cannot acquire preview isolation variables, unknown DOs or a migration',async t=>{
 for(const change of [c=>{c.vars.ADIGUN_PREVIEW_SUPABASE_REF='private';},c=>{c.secrets.required.push('ADIGUN_PREVIEW_TEST_ACCOUNT_ID');},c=>{c.durable_objects.bindings.push({name:'NEW',class_name:'NewClass'});},c=>{c.migrations.push({tag:'new',new_classes:['NewClass']});}]){const f=await fixture(t);const altered=structuredClone(config);change(altered);await assert.rejects(publishAdminProduction({...f.options,config:altered}));assert.equal(f.state.commands.length,0);assert.equal(f.state.calls.length,0);}
});
test('both target profiles need positive preflight and unknown asset metadata remains unknown',async t=>{
 for(const mutate of [r=>{r.privateValuesDisclosed=true;},r=>{r.workers[1].migrationTag='not confirmed';},r=>{r.workers[0].activeContainerMetadataReusable=false;},r=>{r.workers[1].bindingProfileCompatible=false;},r=>{delete r.workers[1].assetRouting;},r=>{r.workers.push(r.workers[1]);}]){const f=await fixture(t,{inspect:async()=>{const result=preflight();mutate(result);return result;}});await assert.rejects(publishAdminProduction(f.options),e=>!e.activationAttempted);assert.equal(f.state.commands.length,0);}
});
test('missing namespace/resource metadata and denied provider reads never reach a dry-run',async t=>{
 for(const mutate of [(b,k)=>k==='zones'?new Response(hidden,{status:403}):undefined,(b,k)=>{if(k==='version')delete b.resources.bindings;},(b,k)=>{if(k==='version')delete b.resources.script_runtime.containers;},(b,k)=>{if(k==='settings')b.bindings.find(row=>row.name==='Sandbox').namespace_id='invalid';},(b,k)=>{if(k==='applications')delete b[0].configuration;},(b,k)=>{if(k==='subdomain')b.enabled=true;}]){const f=await fixture(t,{change:mutate});await assert.rejects(publishAdminProduction(f.options),e=>!e.message.includes(hidden)&&!e.activationAttempted);assert.equal(f.state.commands.length,0);}
});
test('post-activation preview version/tag, namespace/image/config, domains and public flags drift fail without redeploy',async t=>{
 const mutations=[(b,k,w)=>{if(k==='version'&&w===preview)b.annotations['workers/tag']='f'.repeat(40);},(b,k)=>{if(k==='version')b.resources.script_runtime.containers[0].images.sandbox='changed';},(b,k)=>{if(k==='settings')b.bindings.find(row=>row.name==='PRIVATE_VARIABLE').text='changed';},(b,k)=>{if(k==='applications')b[0].configuration.resources.cpu=2;},(b,k)=>{if(k==='domains')b[0].id='changed';},(b,k)=>{if(k==='subdomain')b.previews_enabled=true;}];
 for(const mutate of mutations){const f=await fixture(t,{change:(b,k,s,w)=>{if(s.deployed)return mutate(b,k,w);}});await assert.rejects(publishAdminProduction(f.options),e=>e.activationAttempted&&!e.message.includes(hidden));assert.equal(cliCalls(f).length,2);}
});
test('wrong production tag is polled read-only and never retried as another deploy',async t=>{
 const f=await fixture(t,{change:(b,k,s,w)=>{if(k==='version'&&s.deployed&&w===production)b.annotations['workers/tag']='incorrect';}});await assert.rejects(publishAdminProduction(f.options),e=>e.code==='PRODUCTION_RELEASE_NOT_VERIFIED'&&e.activationAttempted);assert.equal(cliCalls(f).length,2);
});
test('dry-run and possible activation errors stay distinct; unsafe access redirect cannot be reported verified',async t=>{
 for(const duringActivation of [false,true]){const f=await fixture(t);const original=f.options.run;await assert.rejects(publishAdminProduction({...f.options,run:async command=>{if(command.args[0]!==f.options.wranglerCli)return original(command);if(duringActivation&&command.args.includes('--dry-run'))return original(command);throw Error(hidden);}}),e=>e.code===(duringActivation?'PRODUCTION_ACTIVATION_UNCONFIRMED':'LOCAL_DRY_RUN_FAILED')&&e.activationAttempted===duringActivation&&!e.message.includes(hidden));}
 const f=await fixture(t,{change:(b,k,s)=>k==='access'&&s.deployed?new Response(hidden,{status:200}):undefined});await assert.rejects(publishAdminProduction(f.options),e=>e.code==='ACCESS_BOUNDARY_UNCONFIRMED'&&e.activationAttempted);assert.equal(cliCalls(f).length,2);
});
test('already active production source stops without another activation',async t=>{
 const f=await fixture(t,{change:(b,k,s,w)=>{if(k==='version'&&w===production)b.annotations['workers/tag']=sourceSha;}});await assert.rejects(publishAdminProduction(f.options),e=>e.code==='PRODUCTION_SOURCE_ALREADY_ACTIVE'&&!e.activationAttempted);assert.equal(f.state.commands.length,0);
});
test('pure production snapshot comparison keeps preview active version unchanged',()=>{
 const record={bindings:[],subdomain:{enabled:false},containers:[],application:{}};
 const before={domains:[],routes:[],workers:{[preview]:{...record,versionId:previewVersion,tag:sourceSha},[production]:{...record,versionId:oldProduction,tag:null}}};
 const after=structuredClone(before);after.workers[production].versionId=newProduction;after.workers[production].tag=sourceSha;compareProductionSnapshots(before,after,sourceSha,{activation:true});
 after.workers[preview].versionId=newProduction;assert.throws(()=>compareProductionSnapshots(before,after,sourceSha,{activation:true}),e=>e.code==='UNEXPECTED_VERSION_DRIFT');
});

test('accepted source validation or dry-run resource drift cannot trigger activation',async t=>{
 const f=await fixture(t);const original=f.options.run;
 await assert.rejects(publishAdminProduction({...f.options,run:async command=>{if(command.args[0]==='platform/build.mjs')throw Error(hidden);return original(command);}}),e=>e.code==='ACCEPTED_SOURCE_VALIDATION_FAILED'&&!e.activationAttempted);
 assert.equal(cliCalls(f).length,0);
 const g=await fixture(t,{change:(body,kind,state)=>{if(kind==='settings'&&state.commands.some(command=>command.args.includes('--dry-run')))body.bindings.find(binding=>binding.name==='PRIVATE_VARIABLE').text='drift';}});
 await assert.rejects(publishAdminProduction(g.options),e=>e.code==='EXISTING_RESOURCE_DRIFT'&&!e.activationAttempted);assert.equal(cliCalls(g).length,1);assert.equal(g.state.deployed,false);
});
