import assert from 'node:assert/strict';
import test from 'node:test';
import {createAccountService} from './admin-accounts-core.mjs';
import {accountGateway} from './admin-accounts.mjs';
import {createPlatform,resolveRoute} from './router.mjs';
const user='00000000-0000-0000-0000-000000000022',other='00000000-0000-0000-0000-000000000023';
const first='00000000-0000-0000-0000-000000000024',second='00000000-0000-0000-0000-000000000025',requestId='00000000-0000-0000-0000-000000000026';
const product='adigun-simulator',email='synthetic@example.test';
const config={SUPABASE_URL:'https://project.supabase.co',SUPABASE_SECRET_KEYS:'{"default":"sb_secret_test_only"}'};
const identity={ok:true,identity:{role:'Owner',email:'isaacadigunoluwole@gmail.com'}};
function fixture(options={}){
 const calls=[],operations=new Map(),sessionRows=new Map([[first,{id:first,user_id:user,product}],[second,{id:second,user_id:user,product}],['unrelated',{id:other,user_id:other,product:'other-product'}]]);
 const member={id:user,email,product,verifiedMembership:true,owner:false,created_at:'2026-12-06T00:00:00Z'};
 const provider=async(url,init)=>{
  const path=new URL(url).pathname,args=init.body?JSON.parse(init.body):null;calls.push({path,args,method:init.method||'GET'});
  assert.equal(init.headers.apikey,'sb_secret_test_only');assert.equal(init.headers.authorization,undefined);
  if(path.endsWith('/hb_admin_simulator_capabilities')){
   if(options.missing)return Response.json({message:'Not deployed',private:'do not expose'},{status:404});
   return Response.json([{version:1,product,scope:'product-membership',list_accounts:true,list_sessions:true,sign_out_session:true,sign_out_all_sessions:true}]);
  }
  if(path.endsWith('/hb_admin_simulator_accounts'))return Response.json(args.p_test_user&&args.p_test_user!==user?[]:[member]);
  if(path.endsWith('/hb_admin_simulator_account'))return Response.json(args.p_user_id===user?[member]:[]);
  if(path.endsWith('/hb_admin_simulator_sessions'))return Response.json([...sessionRows.values()].filter(row=>row.user_id===args.p_user_id&&row.product===product));
  if(path==='/rest/v1/hb_admin_operations'){
   const id=new URL(url).searchParams.get('id')?.slice(3);return Response.json(id?(operations.has(id)?[operations.get(id)]:[]):[...operations.values()]);
  }
  if(path.endsWith('/hb_admin_simulator_revoke')){
   if(options.ambiguous)throw Error('private provider value');
   if(operations.has(args.p_request_id))return Response.json({product,request_id:args.p_request_id,status:'succeeded',revoked_sessions:operations.get(args.p_request_id).affected_sessions});
   let count=0;
   for(const [id,row] of sessionRows)if(row.product===product&&row.user_id===args.p_user_id&&(args.p_action==='sign_out_all_sessions'||id===args.p_session_id)){sessionRows.delete(id);count++;}
   operations.set(args.p_request_id,{id:args.p_request_id,actor_email:args.p_actor_email,target_user_id:args.p_user_id,target_session_id:args.p_session_id,product_id:product,action:args.p_action,reason:args.p_reason,status:'succeeded',affected_sessions:count});
   return Response.json({product,request_id:args.p_request_id,status:'succeeded',revoked_sessions:count});
  }
  throw Error('Unexpected provider path '+path);
 };
 const service=createAccountService({readEnv:key=>({...config,...options.config})[key],verify:async()=>options.identity||identity,fetcher:provider,isolatedPreview:options.isolatedPreview||false,readOnly:options.readOnly||false});
 const request=(resource='users',query='',body)=>service(new Request('https://function.test/?resource='+resource+'&product='+product+query,body?{method:'POST',body:JSON.stringify(body)}:{}));
 const action=(name='sign_out_session',patch={})=>({product,user_id:user,request_id:requestId,action:name,reason:'Synthetic isolated account review',confirmation:(name==='sign_out_session'?'SIGN OUT SESSION ':'SIGN OUT ALL SESSIONS ')+email+' ON '+product+(name==='sign_out_session'?' SESSION '+first:''),...(name==='sign_out_session'?{session_id:first}:{}),...patch});
 return {calls,operations,sessionRows,request,action,service};
}
test('connector discovery is source bounded and missing deployed capability is unavailable, never zero users',async()=>{
 const f=fixture({missing:true});const list=await (await f.request('connectors')).json();
 assert.equal(list.connectors.length,17);assert.equal(list.connectors.find(c=>c.product===product).status,'unavailable');
 assert.equal(list.connectors.find(c=>c.product==='shared-auth').scope,'shared-auth-project');
 assert.equal(list.connectors.find(c=>c.product==='adigun-token-calculator').status,'cookie-revocation-incomplete');
 const response=await f.request();assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/do not expose|private/);
});
test('product member and recorded session results stay separate and do not claim online devices',async()=>{
 const f=fixture();const users=await (await f.request()).json();assert.deepEqual(users.users.map(u=>u.id),[user]);
 const sessions=await (await f.request('sessions','&user_id='+user)).json();assert.equal(sessions.sessions.length,2);assert.equal(sessions.sessions[0].status,'recorded');
 assert.match(sessions.coverage,/not current device presence/);assert.equal(f.calls.some(c=>c.path.includes('/auth/v1/admin/users')),false);
});
test('single revocation preserves another product and other session; exact retry is idempotent',async()=>{
 const f=fixture();const result=await (await f.request('users','',f.action())).json();assert.equal(result.revoked_sessions,1);
 assert.equal(f.sessionRows.has(first),false);assert.equal(f.sessionRows.has(second),true);assert.equal(f.sessionRows.has('unrelated'),true);
 const retry=await f.request('users','',f.action());assert.equal(retry.status,200);assert.equal((await retry.json()).revoked_sessions,1);
 assert.equal(f.operations.size,1);
 assert.ok(f.calls.every(c=>!c.path.includes('/auth/')&&c.method!=='DELETE'&&c.method!=='PUT'));
});
test('all revocation is product only; stale product/token does not regain a verified membership gate',async()=>{
 const f=fixture();assert.equal(f.sessionRows.has(first),true);
 const result=await (await f.request('users','',f.action('sign_out_all_sessions'))).json();assert.equal(result.revoked_sessions,2);
 const nativeProtectedMembershipGate=sessionId=>f.sessionRows.get(sessionId)?.product===product;
 assert.equal(nativeProtectedMembershipGate(first),false);assert.equal(nativeProtectedMembershipGate(second),false);
 assert.equal(f.sessionRows.has('unrelated'),true);
});
test('cross-product, cross-user, changed retry and unsupported pause cannot write',async()=>{
 const f=fixture();
 assert.equal((await f.request('users','',f.action('sign_out_session',{session_id:other,confirmation:'SIGN OUT SESSION '+email+' ON '+product+' SESSION '+other}))).status,409);
 assert.equal((await f.request('users','',f.action('sign_out_session',{user_id:other}))).status,403);
 assert.equal((await f.request('users','',f.action('pause_login_24h'))).status,409);
 await f.request('users','',f.action());
 assert.equal((await f.request('users','',f.action('sign_out_all_sessions'))).status,409);
 assert.equal(f.operations.size,1);
});
test('unknown connectors and Viewer requests fail before provider access',async()=>{
 const f=fixture({identity:{ok:true,identity:{role:'Viewer',email:'viewer@example.test'}}});
 assert.equal((await f.request()).status,403);assert.equal(f.calls.length,0);
 const otherFixture=fixture();assert.equal((await otherFixture.service(new Request('https://function.test/?product=arbitrary'))).status,400);assert.equal(otherFixture.calls.length,0);
});
test('preview remains read-only or exact isolated test principal; failures do not auto-retry mutation',async()=>{
 const read=fixture({readOnly:true});const readConnector=(await (await read.request('connectors')).json()).connectors.find(row=>row.product===product);assert.equal(readConnector.capabilities.signOutSession,true);assert.equal(readConnector.readOnly,true);assert.equal(readConnector.mutationAvailability.allowed,false);assert.equal((await read.request('users','',read.action())).status,405);assert.equal(read.operations.size,0);
 const isolated=fixture({isolatedPreview:true,config:{SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',ADIGUN_ISOLATED_PREVIEW_REF:'abcdefghijklmnopqrst',ADIGUN_PREVIEW_TEST_ACCOUNT_ID:other}});
 assert.equal((await isolated.request('users','',isolated.action())).status,403);assert.equal(isolated.operations.size,0);
 const failed=fixture({ambiguous:true});const response=await failed.request('users','',failed.action());assert.equal(response.status,502);assert.doesNotMatch(await response.text(),/private provider value/);
 assert.equal(failed.calls.filter(c=>c.path.endsWith('revoke')).length,1);
});
test('gateway forwards only fixed selector fields and account subpaths stay private and role gated',async()=>{
 const origin='https://admin.hephzibahbehulah.com';
 const response=await accountGateway(new Request(origin+'/api/admin/accounts/sessions?product='+product+'&user_id='+user+'&url=https://evil.test'),{},null,target=>{
  assert.equal(target.searchParams.get('resource'),'sessions');assert.equal(target.searchParams.get('product'),product);assert.equal(target.searchParams.get('user_id'),user);assert.equal(target.searchParams.has('url'),false);return Response.json({sessions:[]});
 });assert.equal(response.status,200);
 for(const path of ['/api/admin/accounts/connectors','/api/admin/accounts/sessions']){
  assert.equal(resolveRoute(new URL('https://cyber.hephzibahbehulah.com'+path)).status,404);
  let called=false;const worker=createPlatform({verifyAdmin:async()=>({ok:true,identity:{role:'Viewer'}}),accountAdmin:async()=>{called=true;return Response.json({});}});
  assert.equal((await worker.fetch(new Request(origin+path),{})).status,403);assert.equal(called,false);
 }
});
