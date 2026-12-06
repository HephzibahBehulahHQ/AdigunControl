import assert from 'node:assert/strict';
import test from 'node:test';
import {productConnectorCapabilities,productActionConfirmation,validateProductAccountAction,productSessionRecord,sameProductOperation} from './admin-account-session-contracts.mjs';
const user='00000000-0000-0000-0000-000000000002', session='00000000-0000-0000-0000-000000000003', request='00000000-0000-0000-0000-000000000004';
const connector={product:'adigun-simulator',label:'Simulator',configured:true,verified:true,scope:'product-membership',enforcesSessionOnSensitiveRequests:true,capabilities:{listAccounts:true,listSessions:true,pauseLogin:true,signOutSession:true,signOutAllSessions:true}};
const account={id:user,product:connector.product,email:'test@example.test',verifiedMembership:true};
const actor={role:'Operator',email:'operator@example.test'};
const sessions=[{id:session,user_id:user,product:connector.product}];
const body=action=>({product:connector.product,user_id:user,request_id:request,action,reason:'Isolated test identity review',confirmation:productActionConfirmation(action,account.email,connector.product,session),...(action==='sign_out_session'?{session_id:session}:{})});
const validate=(action,overrides={})=>validateProductAccountAction({body:body(action),actor,account,connector,sessions,...overrides});
test('connector verification and native scope fail closed without provider/name inference',()=>{
 for(const c of [null,{}, {...connector,verified:false},{...connector,configured:false},{...connector,scope:'shared-auth'},{...connector,scope:'cookie'}]){
  const result=productConnectorCapabilities(c);assert.equal(result.status,'unavailable');assert.ok(Object.values(result.capabilities).every(value=>!value));
 }
 assert.equal(productConnectorCapabilities(connector).capabilities.signOutSession,true);
 assert.equal(productConnectorCapabilities({...connector,capabilities:{listAccounts:true}}).capabilities.signOutAllSessions,false);
});
test('single session and all sessions remain separate exact product confirmed actions',()=>{
 assert.equal(validate('sign_out_session').target_session_id,session);
 assert.equal(validate('sign_out_all_sessions').target_session_id,null);
 assert.equal(validate('pause_login_24h').action,'pause_login_24h');
 assert.throws(()=>validate('sign_out_all_sessions',{body:{...body('sign_out_all_sessions'),session_id:session}}),/UNEXPECTED_SESSION_TARGET/);
 assert.throws(()=>validate('sign_out_session',{body:{...body('sign_out_session'),confirmation:body('sign_out_all_sessions').confirmation}}),/EXACT_PRODUCT_ACCOUNT_CONFIRMATION_REQUIRED/);
});
test('role, owner, product membership and unavailable capabilities cannot be bypassed',()=>{
 for(const role of ['Viewer','owner',undefined])assert.throws(()=>validate('sign_out_session',{actor:{...actor,role}}),/ACCOUNT_OPERATOR_REQUIRED/);
 for(const email of ['ISAACADIGUNOLUWOLE@gmail.com','adminhephzibahbehulah@gmail.com'])assert.throws(()=>validate('sign_out_session',{account:{...account,email}}),/OWNER_ACCOUNT_PROTECTED/);
 assert.throws(()=>validate('sign_out_session',{account:{...account,owner:true}}),/OWNER_ACCOUNT_PROTECTED/);
 for(const replacement of [{...account,id:123},{...account,verifiedMembership:false},{...account,product:'other-product'},{...account,id:session}])assert.throws(()=>validate('sign_out_session',{account:replacement}),/PRODUCT_MEMBERSHIP_UNCONFIRMED/);
 assert.throws(()=>validate('sign_out_session',{connector:{...connector,capabilities:{}}}),/PRODUCT_ACTION_UNAVAILABLE/);
});
test('single-session target never falls back to another user/product or all sessions',()=>{
 for(const list of [[],[{id:123,user_id:user,product:connector.product}],[{...sessions[0],user_id:request}],[{...sessions[0],product:'other-product'}],[sessions[0],sessions[0]]])assert.throws(()=>validate('sign_out_session',{sessions:list}),/PRODUCT_SESSION_MEMBERSHIP_UNCONFIRMED/);
 assert.throws(()=>validate('sign_out_session',{body:{...body('sign_out_session'),session_id:undefined}}),/SESSION_REQUIRED/);
});
test('audit reason, operation UUID, exact product and idempotent binding are mandatory',()=>{
 for(const patch of [{request_id:undefined},{request_id:'x'},{product:'other-product'},{action:'__proto__'}])assert.throws(()=>validate('sign_out_session',{body:{...body('sign_out_session'),...patch}}),/INVALID_ACCOUNT_ACTION/);
 assert.throws(()=>validate('sign_out_session',{body:{...body('sign_out_session'),reason:'short'}}),/AUDIT_REASON_REQUIRED/);
 const op=validate('sign_out_session');assert.equal(sameProductOperation(op,op),true);
 for(const patch of [{product:'other-product'},{target_session_id:null},{action:'sign_out_all_sessions'},{reason:'Different investigation reason'}])assert.equal(sameProductOperation({...op,...patch},op),false);
});
test('session records expose no token, IP, cookie or HMAC material and never claim proven active',()=>{
 const raw={...sessions[0],created_at:'2026-12-06T00:00:00Z',refreshed_at:'invalid',expires_at:null,refresh_token:'private-token',refresh_token_hmac_key:'private-hmac',ip:'private-ip',user_agent:'private-agent'};
 const result=productSessionRecord(raw,{product:connector.product,userId:user});
 assert.equal(result.status,'recorded');assert.equal(result.refreshed_at,null);assert.doesNotMatch(JSON.stringify(result),/private-/);
 assert.equal(productSessionRecord({...raw,product:'other-product'},{product:connector.product,userId:user}),null);
 assert.match(productConnectorCapabilities(connector).accessTokenCoverage,/until token expiry/);
});
