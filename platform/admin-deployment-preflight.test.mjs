import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {inspectAdminDeployment} from './admin-deployment-preflight.mjs';
const config=JSON.parse(fs.readFileSync(new URL('../wrangler.json',import.meta.url),'utf8'));
const hidden='PRIVATE_VALUE_NOT_TO_BE_PRINTED';
function settings(name){const prod=name==='adigun-control';return{assets:{run_worker_first:true},bindings:[
 ...Object.entries({...config.vars,ADIGUN_ADMIN_HOST:prod?'admin.hephzibahbehulah.com':'admin-preview.hephzibahbehulah.com'}).filter(([key])=>!prod||key!=='ADIGUN_CLOUDFLARE_ACCOUNT_ID').map(([name,text])=>({name,text,type:'plain_text'})),
 ...config.secrets.required.map(name=>({name,type:'secret_text',text:hidden})),{name:'UNDECLARED_OPTIONAL_SECRET',type:'secret_text',text:hidden},
 {name:'ASSETS',type:'assets'},{name:'AI',type:'ai'},{name:'AI_SEARCH',type:'ai_search_namespace',namespace:'default'},
 ...config.ratelimits.map(rate=>({name:rate.name,type:'ratelimit',namespace_id:rate.namespace_id,simple:rate.simple})),
 ...config.durable_objects.bindings.filter(binding=>!prod||binding.name==='Sandbox').map(binding=>({...binding,type:'durable_object_namespace',namespace_id:(prod?'1':binding.name==='Sandbox'?'2':'3').repeat(32)}))]};}
function fixture(change=()=>{}){const calls=[];return{calls,fetcher:async(url,init)=>{calls.push(url);assert.equal(init.method,'GET');if(url.startsWith('https://api.cloudflare.com/')){assert.equal(init.headers.authorization,'Bearer '+hidden);assert.equal(init.redirect,'error');const name=url.split('/').at(-2),body=settings(name);change(body,name);return Response.json({success:true,result:body});}assert.match(url,/^https:\/\/admin(?:-preview)?\.hephzibahbehulah\.com\/$/);assert.equal(init.headers,undefined);return new Response(null,{status:302,headers:{location:'https://wispy-salad-ae7d.cloudflareaccess.com/cdn-cgi/access/login?token='+hidden}});}};}
test('preflight performs only fixed GETs, does not forward credentials to sites, and reports production drift',async()=>{
 const f=fixture();const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});
 assert.equal(f.calls.length,4);assert.equal(result.readOnly,true);assert.equal(result.workers[0].sourceProfileCompatible,true);assert.equal(result.workers[1].sourceProfileCompatible,false);
 assert.ok(result.workers[1].bindingShape.missingFromLive.includes('ADMIN_APPROVALS'));assert.equal(result.sandboxIsolation,'distinct existing namespaces');assert.ok(result.workers.every(worker=>worker.publicationReady===false));
 const text=JSON.stringify(result);assert.ok(!text.includes(hidden));assert.ok(!text.includes(config.account_id));assert.ok(!text.includes('1'.repeat(32)));assert.ok(!text.includes('2'.repeat(32)));assert.ok(!text.includes('3'.repeat(32)));assert.ok(!text.includes('info'));assert.ok(!text.includes('json'));
});
test('unknown provider metadata and differing variable values never become confirmed parity',async()=>{
 const f=fixture(body=>{delete body.assets;body.bindings.find(binding=>binding.name==='AI_SEARCH').namespace=undefined;body.bindings.find(binding=>binding.name==='SANDBOX_LOG_LEVEL').text=hidden;});
 const result=await inspectAdminDeployment({config,token:hidden,fetcher:f.fetcher});assert.equal(result.workers[0].sourceProfileCompatible,false);assert.equal(result.workers[0].assetRouting,'not returned');assert.equal(result.workers[0].aiSearchNamespace,'not returned');assert.ok(!JSON.stringify(result).includes(hidden));
});
test('missing credentials and provider errors fail closed without disclosing response bodies',async()=>{
 let called=false;await assert.rejects(inspectAdminDeployment({config,fetcher:()=>{called=true;}}),/credentials/);assert.equal(called,false);
 await assert.rejects(inspectAdminDeployment({config,token:hidden,fetcher:async()=>new Response(hidden,{status:403})}),/HTTP 403/);
});
