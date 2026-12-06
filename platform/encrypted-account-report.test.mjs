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
const guarded=accounts=>[{users_visible:true,accounts}];
const audited=events=>[{audit_visible:true,events}];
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
 const request=base(),mock=provider([[{visibility}], guarded([user]),audited([{actor_id:user.id,action:'login',created_at:'2026-01-02T00:00:00Z',ip_address:'DO_NOT_RETURN'}])]);
 const result=await collectReport(request,{token:'synthetic-management-token',fetcher:mock.fetcher});assert.equal(result.status,'complete');assert.equal(mock.calls.length,3);
 for(const {url,init} of mock.calls){assert.equal(url,`https://api.supabase.com/v1/projects/${PROJECT}/database/query/read-only`);assert.equal(init.method,'POST');assert.equal(init.redirect,'error');const body=JSON.parse(init.body);assert.equal(body.disable_statement_timeout,false);assert.match(body.query,/^(select |with proof as \(select )/);assert.doesNotMatch(body.query,/\b(insert|update|delete|grant|revoke|set|create|alter|drop)\b/i);assert.doesNotMatch(body.query,/password|refresh_token|ip_address|user_metadata|select\s+\*/i);}
 assert.equal(result.audit.events[0].action,'login');assert.equal(JSON.stringify(result).includes('DO_NOT_RETURN'),false);
 assert.equal(result.accounts[0].label,'account_1');
});
test('unknown execution role or effective RLS/privilege uncertainty never produces an absence claim or targets query',async()=>{
 for(const change of [{role:'postgres'},{role:'unknown'},{readOnly:false},{usersSelect:false},{usersRlsActive:true},{usersRlsActive:null},{usersPresent:false},{usersColumns:false},{authUsage:false}]){
  const mock=provider([[{visibility:{...visibility,...change}}]]);const report=await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher});assert.equal(report.status,'unavailable');assert.equal(report.reason,'auth_visibility_unproven');assert.deepEqual(report.accounts,[]);assert.equal(mock.calls.length,1);
 }
 assert.match(VISIBILITY_SQL,/has_table_privilege/);assert.match(VISIBILITY_SQL,/row_security_active/);
});
test('records are selected by fingerprints and outputs strictly exclude extra identity/security fields',async()=>{
 const mock=provider([[{visibility}],guarded([{...user,provider:'untrusted-provider-payload',encrypted_password:'DO_NOT_RETURN',raw_user_meta_data:{full_name:'DO_NOT_RETURN'},access_token:'DO_NOT_RETURN',role:'owner'}]),audited([])]);
 const report=await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher});assert.equal(report.status,'complete');assert.equal(report.accounts[0].canonicalProvider,'unknown');assert.equal(JSON.stringify(report).includes('DO_NOT_RETURN'),false);assert.equal('role' in report.accounts[0],false);
 assert.deepEqual(Object.keys(report.accounts[0]).sort(),['label','email','id','createdAt','emailConfirmedAt','lastSignInAt','anonymous','bannedUntil','canonicalProvider'].sort());
 for(const records of [[{...user,email:'different@example.invalid'}],[user,user],[user,user,user]]){const mock=provider([[{visibility}],guarded(records)]);assert.equal((await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher})).status,'unavailable');}
});
test('optional audit is targeted, capped at twenty, action/time only and unavailable under RLS',async()=>{
 const mock=provider([[{visibility:{...visibility,auditRlsActive:true}}],guarded([user])]);const report=await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher});assert.equal(report.audit.status,'unavailable');assert.equal(mock.calls.length,2);
 assert.match(auditQuery([user]),/payload->>'actor_id' in/);assert.match(auditQuery([user]),/limit 20/);assert.match(auditQuery([]),/and false/);assert.throws(()=>auditQuery([{id:"';select"}]));
 const invalid=provider([[{visibility}],guarded([user]),audited(Array(21).fill({action:'login',created_at:'2026-01-01T00:00:00Z'}))]);const overflow=await collectReport(base(),{token:'synthetic',fetcher:invalid.fetcher});assert.equal(overflow.status,'complete');assert.equal(overflow.audit.status,'unavailable');
});
test('errors, denied HTTP access and oversized responses stay private and sanitized',async()=>{
 const raw='DO_NOT_RETURN secret-token owner-email';const failed=await collectReport(base(),{token:'synthetic',fetcher:async()=>{throw Error(raw)}});assert.equal(failed.status,'unavailable');assert.equal(JSON.stringify(failed).includes(raw),false);
 for(const response of [new Response(raw,{status:403}),new Response('x'.repeat(131073))])assert.equal((await collectReport(base(),{token:'synthetic',fetcher:async()=>response})).status,'unavailable');
 let calls=0;assert.equal((await collectReport(base(),{fetcher:async()=>{calls++}})).status,'unavailable');assert.equal(calls,0);
 assert.throws(()=>usersQuery({selectors:['raw@example.invalid'],nonce}));
});
test('encrypted reports have constant padded size and contain no plaintext identity or per-user flags',async()=>{
 const request=base(),mock=provider([[{visibility}],guarded([user]),audited([])]);const report=await collectReport(request,{token:'synthetic',fetcher:mock.fetcher});const envelope=encryptReport(report,request),empty=encryptReport({status:'unavailable',accounts:[]},request);
 assert.equal(Buffer.from(envelope.ciphertext,'base64').length,PADDED_BYTES);assert.equal(JSON.stringify(envelope).length,JSON.stringify(empty).length);assert.deepEqual(decrypt(envelope,request),report);
 for(const sensitive of [email,user.id,'accounts','complete','anonymous'])assert.equal(JSON.stringify(envelope).includes(sensitive),false);
 assert.notEqual(envelope.ciphertext,encryptReport(report,request).ciphertext);
});
test('wrong key, wrong nonce/source and ciphertext/tag/wrapped-key tampering fail authentication',()=>{
 const request=base(),envelope=encryptReport({status:'complete',accounts:[]},request),other=generateKeyPairSync('rsa',{modulusLength:3072});
 assert.throws(()=>decrypt(envelope,request,other.privateKey));assert.throws(()=>decrypt(envelope,{...request,nonce:'c'.repeat(64)}));assert.throws(()=>decrypt(envelope,{...request,sourceSha:'d'.repeat(40)}));assert.throws(()=>decrypt(envelope,{...request,keyFingerprint:'e'.repeat(64)}));
 for(const field of ['ciphertext','tag','wrappedKey']){const bytes=Buffer.from(envelope[field],'base64');bytes[0]^=1;assert.throws(()=>decrypt({...envelope,[field]:bytes.toString('base64')},request));}
});

test('manual workflow is main-only, minimal permission, secret isolated, ciphertext-only one-day retention',async()=>{
 const {readFile}=await import('node:fs/promises');const source=await readFile(new URL('../.github/workflows/encrypted-owner-account-report.yml',import.meta.url),'utf8');
 assert.match(source,/workflow_dispatch:/);assert.doesNotMatch(source,/pull_request_target:|schedule:|^  push:/m);assert.match(source,/github.ref == 'refs\/heads\/main'/);assert.match(source,/environment: supabase/);assert.match(source,/contents: read/);assert.doesNotMatch(source,/contents: write|id-token: write|actions: write/);
 assert.match(source,/SUPABASE_ACCESS_TOKEN: \$\{\{ secrets.SUPABASE_ACCESS_TOKEN \}\}/);assert.match(source,/retention-days: 1/);assert.match(source,/compression-level: 0/);assert.match(source,/path: \$\{\{ steps.encrypted.outputs.artifact_path \}\}/);assert.doesNotMatch(source,/path:.*\*|curl|supabase functions deploy|database\/query['"]|private_key:/);
});
test('CLI without a credential writes only padded ciphertext and a public receipt with no account flags',async()=>{
 const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path'),{execFile}=await import('node:child_process'),{promisify}=await import('node:util');
 const directory=await fs.mkdtemp(path.join(os.tmpdir(),'encrypted-report-test-'));
 try{
  const output=path.join(directory,'outputs');
  const {stdout,stderr}=await promisify(execFile)(process.execPath,[new URL('./encrypted-account-report.mjs',import.meta.url).pathname],{env:{PATH:process.env.PATH,GITHUB_REPOSITORY:'HephzibahBehulahHQ/AdigunControl',GITHUB_REF:'refs/heads/main',GITHUB_SHA:sourceSha,RUNNER_TEMP:directory,GITHUB_OUTPUT:output,ACCOUNT_REPORT_CONFIRMATION:'ENCRYPT OWNER ACCOUNT REPORT',ACCOUNT_REPORT_SELECTOR_1:base().selectors[0],ACCOUNT_REPORT_NONCE:nonce,ACCOUNT_REPORT_PUBLIC_KEY:pem,ACCOUNT_REPORT_AUDIT:'true'}});
  assert.equal(stderr,'');const receipt=JSON.parse(stdout);assert.deepEqual(Object.keys(receipt).sort(),['version','encryptedReportPrepared','source','keyFingerprint','ciphertextSHA256'].sort());
  const filename=(await fs.readFile(output,'utf8')).trim().split('=')[1];assert.equal(path.basename(filename),'owner-account-report.enc.json');const envelope=JSON.parse(await fs.readFile(filename,'utf8'));assert.equal(decrypt(envelope,base()).status,'unavailable');
  assert.equal(Buffer.from(envelope.ciphertext,'base64').length,PADDED_BYTES);assert.equal(stdout.includes(email),false);assert.equal(stdout.includes('unavailable'),false);
  const children=await fs.readdir(path.dirname(filename));assert.deepEqual(children,['owner-account-report.enc.json']);
 }finally{await fs.rm(directory,{recursive:true,force:true});}
});

test('the account-data statement independently proves visibility even after a successful metadata precheck',async()=>{
 for(const row of [{users_visible:false,accounts:[user]},{users_visible:null,accounts:[]},{accounts:[]},{users_visible:'true',accounts:[user]}]){
  const mock=provider([[{visibility}],[row]]);const report=await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher});assert.equal(mock.calls.length,2);assert.equal(report.status,'unavailable');assert.equal(report.reason,'auth_visibility_unproven');assert.deepEqual(report.accounts,[]);
 }
 const sql=usersQuery(base());assert.match(sql,/with proof as \(select/);assert.match(sql,/guard\.users_visible and email is not null/);assert.match(sql,/select guard\.users_visible,coalesce/);assert.match(sql,/row_security_active/);assert.match(sql,/has_table_privilege/);assert.match(sql,/limit 3/);
});
test('audit actors map strictly to private selector labels across two accounts and repeated legitimate events',async()=>{
 const second={...user,id:'abcdefab-1234-4234-8234-123456789abc',email:'second@example.invalid'};
 const request=validateRequest({...base(),recipientPublicKey:pem,selectors:[fingerprintEmail(user.email,nonce),fingerprintEmail(second.email,nonce)]});
 const events=[{actor_id:user.id,action:'login',created_at:'2026-01-03T00:00:00Z'},{actor_id:second.id,action:'user_signedup',created_at:'2026-01-02T00:00:00Z'},{actor_id:user.id,action:'logout',created_at:'2026-01-01T00:00:00Z'}];
 const mock=provider([[{visibility}],guarded([second,user]),audited(events)]);const report=await collectReport(request,{token:'synthetic',fetcher:mock.fetcher});assert.equal(report.audit.status,'complete');assert.deepEqual(report.audit.events.map(event=>[event.accountLabel,event.action]),[['account_1','login'],['account_2','user_signedup'],['account_1','logout']]);
 for(const event of report.audit.events){assert.deepEqual(Object.keys(event).sort(),['accountLabel','action','createdAt'].sort());assert.equal('actor_id' in event,false);}
 const unknown=provider([[{visibility}],guarded([user]),audited([{...events[0],actor_id:second.id}])]);const denied=await collectReport(base(),{token:'synthetic',fetcher:unknown.fetcher});assert.equal(denied.audit.status,'unavailable');assert.deepEqual(denied.audit.events,[]);
 const duplicate=provider([[{visibility}],guarded([user,{...second,id:user.id}])]);const ambiguous=await collectReport(request,{token:'synthetic',fetcher:duplicate.fetcher});assert.equal(ambiguous.status,'unavailable');assert.deepEqual(ambiguous.accounts,[]);assert.equal(duplicate.calls.length,2);
});
test('audit visibility is also re-proven in its own data statement, not inferred from a prior precheck',async()=>{
 const mock=provider([[{visibility}],guarded([user]),[{audit_visible:false,events:[]}]]);const report=await collectReport(base(),{token:'synthetic',fetcher:mock.fetcher});assert.equal(report.status,'complete');assert.equal(report.audit.status,'unavailable');assert.deepEqual(report.audit.events,[]);assert.match(auditQuery([user]),/guard\.audit_visible and payload/);assert.match(auditQuery([user]),/row_security_active/);
});

test('visibility diagnostics stay inside the encrypted report and identify an unproven gate without querying users',async()=>{
 const request=base(),mock=provider([[{visibility:{...visibility,readOnly:false}}]]);
 const result=await collectReport(request,{token:'synthetic-management-token',fetcher:mock.fetcher});
 assert.equal(result.status,'unavailable');assert.equal(mock.calls.length,1);assert.equal(result.visibility.roleConfirmed,true);assert.equal(result.visibility.readOnlyConfirmed,false);assert.deepEqual(result.accounts,[]);
 const envelope=encryptReport(result,request);assert.equal(JSON.stringify(envelope).includes('readOnlyConfirmed'),false);assert.equal(decrypt(envelope,request).visibility.readOnlyConfirmed,false);
});
