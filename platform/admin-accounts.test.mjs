import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createAccountService} from './admin-accounts-core.mjs';
import {accountGateway} from './admin-accounts.mjs';
import {createPlatform,resolveRoute} from './router.mjs';
const environment=name=>({SUPABASE_URL:'https://project.supabase.co',SUPABASE_SECRET_KEYS:'{"default":"sb_secret_test_only"}'}[name]);
const approved=async()=>({ok:true});

test('concurrent retries of one operation record the request once and change the provider once', async () => {
 const userId = '00000000-0000-0000-0000-000000000012';
 const requestId = '00000000-0000-0000-0000-000000000021';
 const email = 'test@example.test';
 const reason = 'Requested by test account owner';
 let recorded;
 let writes = 0;
 let releaseWrite;
 let writeStarted;
 const started = new Promise(resolve => { writeStarted = resolve; });
 const release = new Promise(resolve => { releaseWrite = resolve; });
 const service = createAccountService({readEnv: environment, verify: approved, fetcher: async (url, init) => {
  if (url.includes('hb_admin_operations')) {
   if (init.method === 'POST') {
    assert.match(init.headers.Prefer, /ignore-duplicates/);
    if (recorded) return Response.json([]);
    recorded = JSON.parse(init.body);
    return Response.json([{id: recorded.id}]);
   }
   if (init.method === 'PATCH') {
    recorded.status = JSON.parse(init.body).status;
    return new Response(null, {status: 204});
   }
   return Response.json([recorded]);
  }
  if (init.method === 'PUT') {
   writes++;
   writeStarted();
   await release;
   return Response.json({id: userId, email, banned_until: new Date(Date.now() + 86400000).toISOString()});
  }
  return Response.json({id: userId, email});
 }});
 const send = (auditReason = reason) => service(new Request('https://service.test/', {
  method: 'POST',
  body: JSON.stringify({request_id: requestId, user_id: userId, action: 'pause_login_24h',
   confirmation: 'PAUSE LOGIN ' + email, reason: auditReason})
 }));
 const first = send();
 await started;
 try {
  assert.equal((await send()).status, 409);
  assert.equal((await send('Different operation reason')).status, 409);
 } finally {
  releaseWrite();
 }
 assert.equal((await first).status, 200);
 assert.equal((await (await send()).json()).request_id, requestId);
 assert.equal(recorded.status, 'succeeded');
 assert.equal(writes, 1);
});

test('an ambiguous provider outcome keeps its audit request open and cannot be repeated', async () => {
 const requestId = '00000000-0000-0000-0000-000000000031';
 let status;
 let writes = 0;
 let audit;
 const service = createAccountService({readEnv: environment, verify: approved, fetcher: async (url, init) => {
  if (url.includes('hb_admin_operations')) {
   if (init.method === 'POST') {
    if (audit) return Response.json([]);
    audit = JSON.parse(init.body);
    return Response.json([{id: audit.id}]);
   }
   if (init.method === 'PATCH') status = JSON.parse(init.body).status;
   return Response.json([audit]);
  }
  if (init.method === 'PUT') {
   writes++;
   return new Response(null, {status: 503});
  }
  return Response.json({email: 'test@example.test'});
 }});
 const send = () => service(new Request('https://service.test/', {
  method: 'POST', body: JSON.stringify({request_id: requestId,
   user_id: '00000000-0000-0000-0000-000000000032', action: 'allow_login',
   confirmation: 'ALLOW LOGIN test@example.test', reason: 'Request from account owner'})
 }));
 const result = await send();
 assert.equal(result.status, 502);
 assert.equal((await result.json()).request_id, requestId);
 assert.equal((await send()).status, 409);
 assert.equal(writes, 1);
 assert.equal(status, undefined);
});
test('account administration refuses an unauthenticated request before reading credentials',async()=>{let touched=false;const service=createAccountService({readEnv:()=>{touched=true;},verify:async()=>({ok:false}),fetcher:async()=>{touched=true;}});assert.equal((await service(new Request('https://service.test/'))).status,401);assert.equal(touched,false);});
test('account list exposes only the intended account fields',async()=>{const service=createAccountService({readEnv:environment,verify:approved,fetcher:async(url,init)=>{assert.equal(init.headers.apikey,'sb_secret_test_only');assert.equal(init.headers.authorization,undefined);return Response.json({users:[{id:'user',email:'student@example.test',encrypted_password:'never-return',raw_user_meta_data:{admin:true}}],total:1});}});const result=await service(new Request('https://service.test/?resource=users'));const text=await result.text();assert.equal(result.status,200);assert.equal(text.includes('never-return'),false);assert.equal(text.includes('raw_user_meta_data'),false);assert.equal(text.includes('sb_secret_'),false);assert.equal(JSON.parse(text).users[0].owner,false);});
test('owner account cannot be paused or unpaused through member controls',async()=>{let calls=0;const service=createAccountService({readEnv:environment,verify:approved,fetcher:async()=>{calls++;return Response.json({id:'00000000-0000-0000-0000-000000000001',email:'isaacadigunoluwole@gmail.com'});}});const result=await service(new Request('https://service.test/',{method:'POST',body:JSON.stringify({user_id:'00000000-0000-0000-0000-000000000001',action:'pause_login_24h'})}));assert.equal(result.status,403);assert.equal(calls,1);});
test('member pause records an audit entry before changing the provider account',async()=>{const calls=[];const id='00000000-0000-0000-0000-000000000002';const service=createAccountService({readEnv:environment,verify:approved,fetcher:async(url,init)=>{calls.push({url,method:init.method||'GET',body:init.body?JSON.parse(init.body):null});if(url.includes('hb_admin_operations')&&init.method==='POST')return Response.json([{id:JSON.parse(init.body).id}]);if(url.includes('hb_admin_operations'))return new Response(null,{status:204});return Response.json({id,email:'student@example.test',banned_until:init.method==='PUT'?new Date(Date.now()+86400000).toISOString():null});}});const result=await service(new Request('https://service.test/',{method:'POST',body:JSON.stringify({user_id:id,action:'pause_login_24h',confirmation:'PAUSE LOGIN student@example.test',reason:'Suspicious account activity reported'})}));assert.equal(result.status,200);assert.deepEqual(calls.map(x=>x.method),['GET','POST','PUT','PATCH']);assert.equal(calls[2].body.ban_duration,'24h');assert.match((await result.json()).message,/until expiry/);});
test('invalid account actions cannot reach the provider',async()=>{let calls=0;const service=createAccountService({readEnv:environment,verify:approved,fetcher:async()=>{calls++;}});const result=await service(new Request('https://service.test/',{method:'POST',body:'{"action":"delete_all","user_id":"any"}'}));assert.equal(result.status,400);assert.equal(calls,0);});
test('audit finalization failure cannot report an applied account change as failed',async()=>{const statuses=[];const service=createAccountService({readEnv:environment,verify:approved,fetcher:async(url,init)=>{if(init.method==='PATCH'){statuses.push(JSON.parse(init.body).status);return Response.json({error:'audit unavailable'},{status:503});}if(init.method==='POST')return Response.json([{id:JSON.parse(init.body).id}]);return Response.json({id:'00000000-0000-0000-0000-000000000002',email:'student@example.test'});}});const response=await service(new Request('https://service.test/',{method:'POST',body:JSON.stringify({user_id:'00000000-0000-0000-0000-000000000002',action:'allow_login',confirmation:'ALLOW LOGIN student@example.test',reason:'Verified the support request with the account owner'})}));assert.equal(response.status,200);const data=await response.json();assert.match(data.message,/allowed/);assert.match(data.audit_warning,/succeeded/);assert.deepEqual(statuses,['succeeded']);});
test('both owner identities are protected',async()=>{const service=createAccountService({readEnv:environment,verify:approved,fetcher:async()=>Response.json({email:'adminhephzibahbehulah@gmail.com'})});assert.equal((await service(new Request('https://service.test/',{method:'POST',body:JSON.stringify({user_id:'00000000-0000-0000-0000-000000000002',action:'pause_login_24h'})}))).status,403);});
test('account gateway rejects foreign write origins before network access',async()=>{let called=false;const response=await accountGateway(new Request('https://admin.hephzibahbehulah.com/api/admin/accounts',{method:'POST',headers:{origin:'https://evil.test'},body:'{}'}),{},null,async()=>{called=true;});assert.equal(response.status,403);assert.equal(called,false);});
test('account gateway enforces rate limit and refuses redirects',async()=>{const request=new Request('https://admin.hephzibahbehulah.com/api/admin/accounts');assert.equal((await accountGateway(request,{API_LIMITER:{limit:async()=>({success:false})}},null,async()=>{throw Error('must not fetch');})).status,429);assert.equal((await accountGateway(request,{},null,async()=>new Response(null,{status:302,headers:{location:'https://evil.test'}}))).status,502);});
test('public origins cannot reach owner account scripts or APIs',()=>{for(const host of ['engineering','cyber'])for(const path of ['/_hb/admin-accounts-ui.js','/api/admin/accounts','/api/admin/accounts/events'])assert.equal(resolveRoute(new URL('https://'+host+'.hephzibahbehulah.com'+path)).status,404);});
test('private account API authenticates before contacting its service',async()=>{let called=false;const worker=createPlatform({verifyAdmin:async()=>({ok:false}),accountAdmin:async()=>{called=true;}});assert.equal((await worker.fetch(new Request('https://admin.hephzibahbehulah.com/api/admin/accounts'),{})).status,401);assert.equal(called,false);});

test('account mutations require exact account confirmation and an auditable reason',async()=>{let writes=0;const service=createAccountService({readEnv:environment,verify:approved,fetcher:async(url,init)=>{if(init.method==='POST'||init.method==='PUT')writes++;return Response.json({id:'00000000-0000-0000-0000-000000000002',email:'student@example.test'});}});const badTarget=await service(new Request('https://service.test/',{method:'POST',body:JSON.stringify({user_id:'00000000-0000-0000-0000-000000000002',action:'pause_login_24h',confirmation:'PAUSE LOGIN other@example.test',reason:'Risk confirmed by review'})}));assert.equal(badTarget.status,400);const noReason=await service(new Request('https://service.test/',{method:'POST',body:JSON.stringify({user_id:'00000000-0000-0000-0000-000000000002',action:'pause_login_24h',confirmation:'PAUSE LOGIN student@example.test',reason:'short'})}));assert.equal(noReason.status,400);assert.equal(writes,0);});

test('private account console masks sensitive details by default and stays keyboard operable',()=>{const ui=fs.readFileSync(new URL('./admin-accounts-ui.js',import.meta.url),'utf8');assert.match(ui,/privacy\.checked=true/);assert.match(ui,/Hide email and IP details/);assert.match(ui,/masked\(row\.email\|\|row\.id,'email'\)/);assert.match(ui,/ArrowDown/);assert.match(ui,/not available in this account feed/);assert.doesNotMatch(ui,/\.innerHTML\s*=/);});


test('preview account requests use the preview audience and cannot mutate accounts', async () => {
 const accessAudience = 'f'.repeat(64);
 const service = createAccountService({
  accessAudience,
  readOnly:true,
  readEnv:()=>{throw Error('No account provider access permitted');},
  verify:async (_request,access)=>{assert.equal(access.ADIGUN_ACCESS_AUD,accessAudience);return {ok:true};},
 });
 const denied=await service(new Request('https://service.test/',{method:'POST'}));
 assert.equal(denied.status,405);
 const url='https://admin-preview.hephzibahbehulah.com/api/admin/accounts';
 const response=await accountGateway(new Request(url),{},null,async target=>{
  assert.equal(target.pathname,'/functions/v1/hb-admin-accounts-preview');
  return Response.json({users:[]});
 });
 assert.equal(response.status,200);
});
