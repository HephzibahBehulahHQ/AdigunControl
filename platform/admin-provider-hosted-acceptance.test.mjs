import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {syntheticSessionAcceptance,existingApiCredentials,verifiedSyntheticUser,syntheticIdentityLookupSql,syntheticCleanupVerificationSql} from './admin-provider-hosted-acceptance.mjs';
const nonce='a'.repeat(64),jwt=claims=>'header.'+Buffer.from(JSON.stringify(claims)).toString('base64url')+'.fixture';
const credentials={service:'test-service',public:'test-public'};
function fixture({wrongCleanupIdentity=false,denySignup=false,ignoreRequestedId=false,uncertainAfterCreate=false,filteredCleanup=false,filteredIdentityLookup=false}={}){
 const users=new Map(),sessions=new Map(),members=new Set(),audits=new Map(),deletes=[],calls=[],manifests=[];
 const error=code=>Object.assign(Error('synthetic provider rejection'),{providerCode:code});
 const project=async(path,options)=>{
  calls.push({path,method:options.method||'GET'});const body=options.body;
  if(path==='/auth/v1/admin/users'){
   if(denySignup)throw Error('synthetic unavailable');assert.ok(body.id);assert.equal(body.email_confirm,true);assert.ok(body.email.endsWith('@example.invalid'));assert.equal(body.app_metadata.hb_admin_acceptance,nonce);
   const user={id:ignoreRequestedId?randomUUID():body.id,email:body.email,app_metadata:body.app_metadata,created_at:new Date().toISOString()};users.set(user.id,user);if(uncertainAfterCreate)throw Error('Synthetic create response lost');return user;
  }
  if(path==='/auth/v1/token?grant_type=password'){
   const user=[...users.values()].find(user=>user.email===body.email);assert.ok(user);const id=randomUUID();sessions.set(id,{id,user});return {access_token:jwt({sub:user.id,session_id:id}),refresh_token:'never-return-refresh-fixture'};
  }
  const target=/^\/auth\/v1\/admin\/users\/(.+)$/.exec(path);
  if(target){const user=users.get(target[1]);if(!user)throw Object.assign(Error('synthetic absent'),{providerStatus:404});if(options.method==='DELETE'){assert.equal(user.app_metadata.hb_admin_acceptance,nonce);deletes.push(user.id);users.delete(user.id);for(const [id,session]of sessions)if(session.user.id===user.id){sessions.delete(id);members.delete(id);}return user;}return wrongCleanupIdentity?{...user,app_metadata:{hb_admin_acceptance:'different'}}:user;}
  const claims=options.jwt&&options.jwt!==credentials.service?JSON.parse(Buffer.from(options.jwt.split('.')[1],'base64url')):null;
  if(path==='/auth/v1/user')return users.get(claims.sub);
  if(path==='/rest/v1/rpc/adigun_simulator_has_verified_product_session')return members.has(claims.session_id);
  if(path==='/rest/v1/adigun_simulator_cloud_projects'){if(!members.has(claims.session_id))throw error('42501');assert.equal(body.user_id,claims.sub);return null;}
  if(path.startsWith('/rest/v1/hb_admin_operations')){const id=/id=eq\.([^&]+)/.exec(path)[1];return audits.has(id)?[audits.get(id)]:[];}
  if(path==='/rest/v1/rpc/hb_admin_simulator_revoke'){
   if(options.key!==credentials.service)throw error('42501');assert.ok(users.has(body.p_user_id));
   if(audits.has(body.p_request_id)){const previous=audits.get(body.p_request_id);if(previous.action!==body.p_action)throw error('23505');return {status:'succeeded',revoked_sessions:previous.affected_sessions};}
   if(body.p_action==='sign_out_session'&&sessions.get(body.p_session_id)?.user.id!==body.p_user_id)throw error('42501');
   let count=0;for(const id of members)if(sessions.get(id)?.user.id===body.p_user_id&&(body.p_action==='sign_out_all_sessions'||id===body.p_session_id)){members.delete(id);count++;}
   audits.set(body.p_request_id,{id:body.p_request_id,status:'succeeded',affected_sessions:count,action:body.p_action});return {status:'succeeded',revoked_sessions:count};
  }
  assert.fail('Unexpected synthetic request');
 };
 const management=async(path,options)=>{
  const sql=options.body.query;assert.ok(['/database/query','/database/query/read-only'].includes(path));
  if(sql.includes('insert into adigun_simulator_private.product_accounts')){for(const [id,session]of sessions)if(sql.includes(id)&&sql.includes(session.user.id))members.add(id);return [];}
  if(sql.includes('delete from public.hb_admin_operations')){for(const id of audits.keys())if(sql.includes(id))audits.delete(id);return [];}
  if(sql.includes('as cleanup_identity_visible')){assert.equal(path,'/database/query');assert.equal(options.body.read_only,false);return [{cleanup_identity_visible:!filteredIdentityLookup,unproven_reserved_email_present:false,accounts:filteredIdentityLookup?[]:[...users.values()]}];}
  if(sql.includes('as cleanup_visible')){assert.equal(path,'/database/query');assert.equal(options.body.read_only,false);return [{cleanup_visible:!filteredCleanup,clean:filteredCleanup||users.size===0&&members.size===0&&audits.size===0}];}assert.fail('Unexpected synthetic SQL');
 };
 return {users,sessions,members,audits,deletes,calls,options:{management,project,credentials,nonce,persistManifest:async value=>manifests.push(structuredClone(value))}};
}
test('fresh synthetic acceptance exercises real protocol sequence, concurrent replay and bounded cleanup',async()=>{
 const f=fixture();const receipt=await syntheticSessionAcceptance(f.options);assert.equal(receipt.syntheticSessionTestsPassed,true);assert.equal(receipt.syntheticCleanupVerified,true);assert.equal(receipt.hostedOwnerProtectionTested,false);assert.equal(receipt.emailOtpFlowTested,false);assert.equal(f.users.size,0);assert.equal(f.audits.size,0);assert.equal(f.deletes.length,2);assert.ok(f.calls.every(call=>!call.path.includes('ban')));
});
test('cleanup will not delete a changed or unproven identity',async()=>{
 const f=fixture({wrongCleanupIdentity:true});await assert.rejects(syntheticSessionAcceptance(f.options),error=>error.acceptanceReceipt.syntheticCleanupVerified===false);assert.equal(f.deletes.length,0);assert.equal(f.users.size,2);
 const failed=fixture({denySignup:true});await assert.rejects(syntheticSessionAcceptance(failed.options));assert.equal(failed.deletes.length,0);
});
test('existing keys must have explicit legacy role and synthetic identities require trusted nonce/time/email',()=>{
 const key=role=>'eyJhbGciOiJIUzI1NiJ9.'+Buffer.from(JSON.stringify({role})).toString('base64url')+'.signature';assert.deepEqual(existingApiCredentials([{name:'service_role',api_key:key('service_role')},{name:'anon',api_key:key('anon')}]),{service:key('service_role'),public:key('anon')});
 assert.throws(()=>existingApiCredentials([{name:'service_role',api_key:key('anon')} ]));
 assert.throws(()=>verifiedSyntheticUser({id:randomUUID(),email:'other@example.invalid',app_metadata:{hb_admin_acceptance:nonce},created_at:new Date().toISOString()},{email:'test@example.invalid',nonce,started:Date.now()}));
});

test('returned fresh ID may differ from requested ID and is persisted/cleaned without orphaning it',async()=>{
 const f=fixture({ignoreRequestedId:true});const result=await syntheticSessionAcceptance(f.options);assert.equal(result.syntheticCleanupVerified,true);assert.equal(f.users.size,0);assert.equal(f.deletes.length,2);
 const lost=fixture({ignoreRequestedId:true,uncertainAfterCreate:true});await assert.rejects(syntheticSessionAcceptance(lost.options),error=>error.acceptanceReceipt.syntheticCleanupVerified===true&&error.acceptanceReceipt.syntheticSessionTestsPassed===false);assert.equal(lost.users.size,0);assert.equal(lost.deletes.length,1);
});
test('RLS-filtered identity/count evidence never becomes a clean claim',async()=>{
 const filtered=fixture({filteredCleanup:true});await assert.rejects(syntheticSessionAcceptance(filtered.options),error=>error.acceptanceReceipt.syntheticCleanupVerified===false);
 const invisible=fixture({filteredIdentityLookup:true});await assert.rejects(syntheticSessionAcceptance(invisible.options),error=>error.acceptanceReceipt.syntheticCleanupVerified===false);assert.equal(invisible.deletes.length,0);
 const lookup=syntheticIdentityLookupSql([{email:'hb-admin-'+nonce.slice(0,32)+'-0@example.invalid'}],nonce,Date.now());assert.match(lookup,/raw_app_meta_data/);assert.match(lookup,/cleanup_identity_visible/);assert.match(lookup,/row_security_active/);assert.match(lookup,/unproven_reserved_email_present/);
 const check=syntheticCleanupVerificationSql([randomUUID()],[randomUUID()]);assert.match(check,/cleanup_visible/);assert.doesNotMatch(check,/transaction_read_only/);assert.match(check,/row_security_active/);
});
