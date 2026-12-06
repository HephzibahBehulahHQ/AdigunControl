import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,privateDecrypt,createDecipheriv,constants,createHash} from 'node:crypto';
import {validateRequest,fingerprintEmail,collectReport,encryptReport,reportAAD,usersQuery,auditQuery,VISIBILITY_SQL,PADDED_BYTES,PROJECT} from './encrypted-account-report.mjs';
const pair=generateKeyPairSync('rsa',{modulusLength:3072});
const pem=pair.publicKey.export({type:'spki',format:'pem'});
const nonce='a'.repeat(64),sourceSha='b'.repeat(40),email='reader@example.invalid';
const base=()=>validateRequest({selectors:[fingerprintEmail(email,nonce)],nonce,sourceSha,recipientPublicKey:pem,includeAudit:true});
const visibility={role:'supabase_read_only_user',readOnly:true,authUsage:true,usersPresent:true,usersSelect:true,usersRlsActive:false,usersColumns:true,auditPresent:true,auditSelect:true,auditRlsActive:false,auditColumns:true};
const user={id:'12345678-1234-4234-8234-123456789abc',email,created_at:'2026-01-01T00:00:00Z',email_confirmed_at:null,last_sign_in_at:null,is_anonymous:false,banned_until:null,provider:'email'};
function provider(replies){const calls=[];return {calls,fetcher:async(url,init)=>{calls.push({url,init});const reply=replies.shift();if(reply instanceof Error)throw reply;return Response.json(reply);}};}
function decrypt(envelope,request,privateKey=pair.privateKey){const aad=reportAAD(request);const key=privateDecrypt({key:privateKey,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256',oaepLabel:aad},Buffer.from(envelope.wrappedKey,'base64'));try{const decipher=createDecipheriv('aes-256-gcm',key,Buffer.from(envelope.iv,'base64'));decipher.setAAD(aad);decipher.setAuthTag(Buffer.from(envelope.tag,'base64'));const bytes=Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext,'base64')),decipher.final()]);return JSON.parse(bytes.subarray(4,4+bytes.readUInt32BE(0)).toString());}finally{key.fill(0);}}
test('selectors are bounded unique hex values and recipient is a strong public-only RSA key',()=>{
 const request=base();assert.equal(request.keyFingerprint,createHash('sha256').update(pair.publicKey.export({type:'spki',format:'der'})).digest('hex'));
 assert.equal(fingerprintEmail(' READER@EXAMPLE.INVALID ',nonce),request.selectors[0]);
 for(const selectors of [[],['email@example.invalid'],['a'.repeat(64),'a'.repeat(64)],['1'.repeat(64),'2'.repeat(64),'3'.repeat(64)]])assert.throws(()=>validateRequest({...request,selectors,recipientPublicKey:pem}));
 assert.throws(()=>validateRequest({...request,nonce:"'",recipientPublicKey:pem}));
 const weak=generateKeyPairSync('rsa',{modulusLength:2048});assert.throws(()=>validateRequest({...request,recipientPublicKey:weak.publicKey.export({type:'spki',format:'pem'})}));
 assert.throws(()=>validateRequest({...request,recipientPublicKey:pair.privateKey.export({type:'pkcs8',format:'pem'})}));
});
test('only the fixed dedicated readonly endpoint and fixed bounded SELECTs are used',async()=>{
 const request=base(),mock=provider([[{visibility}], [user],[{action:'login',created_at:'2026-01-02T00:00:00Z',ip_address:'DO_NOT_RETURN'}]]);
 const result=await collectReport(request,{token:'synthetic-management-token',fetcher:mock.fetcher});assert.equal(result.status,'complete');assert.equal(mock.calls.length,3);
 for(const {url,init} of mock.calls){assert.equal(url,`https://api.supabase.com/v1/projects/${PROJECT}/database/query/read-only`);assert.equal(init.method,'POST');assert.equal(init.redirect,'error');const body=JSON.parse(init.body);assert.equal(body.disable_statement_timeout,false);assert.ok(body.query.startsWith('select '));assert.doesNotMatch(body.query,/\b(insert|update|delete|grant|revoke|set|create|alter|drop)\b/i);assert.doesNotMatch(body.query,/password|refresh_token|ip_address|user_metadata|select\s+\*/i);}
 assert.equal(result.audit.events[0].action,'login');assert.equal(JSON.stringify(result).includes('DO_NOT_RETURN'),false);
 assert.equal(result.accounts[0].label,'account_1');
});
test('unknown execution role or effective RLS/privilege uncertainty never produces an absence claim or targets query',async()=>{
 for(const change of [{role:'postgres'},{role:'unknown'},{readOnly:false},{usersSelect:false},{usersRlsActive:true},{usersRlsActive:null},{usersPresent:false},{usersColumns:false},{authUsage:false}]){
  const mock=provider([[{visibility:{...visibility,...change}}]]);const report=await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher});assert.equal(report.status,'unavailable');assert.deepEqual(report.accounts,[]);assert.equal(mock.calls.length,1);
 }
 assert.match(VISIBILITY_SQL,/has_table_privilege/);assert.match(VISIBILITY_SQL,/row_security_active/);
});
test('records are selected by fingerprints and outputs strictly exclude extra identity/security fields',async()=>{
 const mock=provider([[{visibility}],[{...user,provider:'untrusted-provider-payload',encrypted_password:'DO_NOT_RETURN',raw_user_meta_data:{full_name:'DO_NOT_RETURN'},access_token:'DO_NOT_RETURN',role:'owner'}],[]]);
 const report=await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher});assert.equal(report.status,'complete');assert.equal(report.accounts[0].canonicalProvider,'unknown');assert.equal(JSON.stringify(report).includes('DO_NOT_RETURN'),false);assert.equal('role' in report.accounts[0],false);
 assert.deepEqual(Object.keys(report.accounts[0]).sort(),['label','email','id','createdAt','emailConfirmedAt','lastSignInAt','anonymous','bannedUntil','canonicalProvider'].sort());
 for(const records of [[{...user,email:'different@example.invalid'}],[user,user],[user,user,user]]){const mock=provider([[{visibility}],records]);assert.equal((await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher})).status,'unavailable');}
});
test('optional audit is targeted, capped at twenty, action/time only and unavailable under RLS',async()=>{
 const mock=provider([[{visibility:{...visibility,auditRlsActive:true}}],[user]]);const report=await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher});assert.equal(report.audit.status,'unavailable');assert.equal(mock.calls.length,2);
 assert.match(auditQuery([user]),/payload->>'actor_id' in/);assert.match(auditQuery([user]),/limit 20$/);assert.match(auditQuery([]),/where false/);assert.throws(()=>auditQuery([{id:"';select"}]));
 const invalid=provider([[{visibility}],[user],Array(21).fill({action:'login',created_at:'2026-01-01T00:00:00Z'})]);const overflow=await collectReport(base(),{token:'synthetic',fetcher:invalid.fetcher});assert.equal(overflow.status,'complete');assert.equal(overflow.audit.status,'unavailable');
});
test('errors, denied HTTP access and oversized responses stay private and sanitized',async()=>{
 const raw='DO_NOT_RETURN secret-token owner-email';const failed=await collectReport(base(),{token:'synthetic',fetcher:async()=>{throw Error(raw)}});assert.equal(failed.status,'unavailable');assert.equal(JSON.stringify(failed).includes(raw),false);
 for(const response of [new Response(raw,{status:403}),new Response('x'.repeat(131073))])assert.equal((await collectReport(base(),{token:'synthetic',fetcher:async()=>response})).status,'unavailable');
 let calls=0;assert.equal((await collectReport(base(),{fetcher:async()=>{calls++}})).status,'unavailable');assert.equal(calls,0);
 assert.throws(()=>usersQuery({selectors:['raw@example.invalid'],nonce}));
});
test('encrypted reports have constant padded size and contain no plaintext identity or per-user flags',async()=>{
 const request=base(),mock=provider([[{visibility}],[user],[]]);const report=await collectReport(request,{token:'synthetic',fetcher:mock.fetcher});const envelope=encryptReport(report,request),empty=encryptReport({status:'unavailable',accounts:[]},request);
 assert.equal(Buffer.from(envelope.ciphertext,'base64').length,PADDED_BYTES);assert.equal(JSON.stringify(envelope).length,JSON.stringify(empty).length);assert.deepEqual(decrypt(envelope,request),report);
 for(const sensitive of [email,user.id,'accounts','complete','anonymous'])assert.equal(JSON.stringify(envelope).includes(sensitive),false);
 assert.notEqual(envelope.ciphertext,encryptReport(report,request).ciphertext);
});
test('wrong key, wrong nonce/source and ciphertext/tag/wrapped-key tampering fail authentication',()=>{
 const request=base(),envelope=encryptReport({status:'complete',accounts:[]},request),other=generateKeyPairSync('rsa',{modulusLength:3072});
 assert.throws(()=>decrypt(envelope,request,other.privateKey));assert.throws(()=>decrypt(envelope,{...request,nonce:'c'.repeat(64)}));assert.throws(()=>decrypt(envelope,{...request,sourceSha:'d'.repeat(40)}));assert.throws(()=>decrypt(envelope,{...request,keyFingerprint:'e'.repeat(64)}));
 for(const field of ['ciphertext','tag','wrappedKey']){const bytes=Buffer.from(envelope[field],'base64');bytes[0]^=1;assert.throws(()=>decrypt({...envelope,[field]:bytes.toString('base64')},request));}
});
