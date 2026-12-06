import {createPublicKey,createHash,randomBytes,publicEncrypt,createCipheriv,constants} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
export const PROJECT='vnckoocsookbaqalybje';
export const REPOSITORY='HephzibahBehulahHQ/AdigunControl';
export const PADDED_BYTES=65536;
const hex=/^[a-f0-9]{64}$/;
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const providers=new Set(['email','google','github','apple','azure','facebook','discord','gitlab','keycloak','linkedin','linkedin_oidc','notion','slack','slack_oidc','spotify','twitch','twitter','workos','zoom','fly','figma','kakao']);
const actions=new Set(['login','logout','user_signedup','user_signedin','user_recovery_requested','user_confirmation_requested','user_updated_password','user_updated_email','user_invited','user_deleted','user_banned','user_modified','token_refreshed','token_revoked','password_recovery_requested','mfa_factor_enrolled','mfa_factor_verified','mfa_factor_unenrolled']);
const reject=()=>{throw Error('REPORT_INPUT_REJECTED');};
export function fingerprintEmail(email,nonce){
 if(typeof email!=='string'||!email.trim()||email.length>320||!hex.test(nonce||''))reject();
 return createHash('sha256').update(email.trim().toLowerCase()+':'+nonce,'utf8').digest('hex');
}
export function validateRequest({selectors,nonce,sourceSha,recipientPublicKey,includeAudit=false}){
 if(!Array.isArray(selectors)||selectors.length<1||selectors.length>2||selectors.some(s=>typeof s!=='string'||!hex.test(s))||new Set(selectors).size!==selectors.length||!hex.test(nonce||'')||!/^[a-f0-9]{40}$/.test(sourceSha||'')||typeof includeAudit!=='boolean')reject();
 if(typeof recipientPublicKey!=='string'||recipientPublicKey.length>4096||!/^-----BEGIN PUBLIC KEY-----\r?\n[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----\s*$/.test(recipientPublicKey))reject();
 let key;try{key=createPublicKey(recipientPublicKey);}catch{reject();}
 if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength<3072||key.asymmetricKeyDetails.modulusLength>8192)reject();
 const keyFingerprint=createHash('sha256').update(key.export({type:'spki',format:'der'})).digest('hex');
 return {selectors:[...selectors],nonce,sourceSha,includeAudit,key,keyFingerprint};
}
// Fixed SELECT only. Effective RLS visibility must be proven, not inferred from an empty result.
export const VISIBILITY_SQL=`select pg_catalog.jsonb_build_object(
 'role',current_user,'readOnly',pg_catalog.current_setting('transaction_read_only')='on',
 'authUsage',pg_catalog.has_schema_privilege(current_user,'auth','USAGE'),
 'usersPresent',pg_catalog.to_regclass('auth.users') is not null,
 'usersSelect',case when pg_catalog.to_regclass('auth.users') is not null then pg_catalog.has_table_privilege(current_user,'auth.users','SELECT') else false end,
 'usersRlsActive',case when pg_catalog.to_regclass('auth.users') is not null then pg_catalog.row_security_active('auth.users'::regclass) else true end,
 'usersColumns',(select count(*)=8 from pg_catalog.pg_attribute where attrelid=pg_catalog.to_regclass('auth.users') and attnum>0 and not attisdropped and attname in ('id','email','created_at','email_confirmed_at','last_sign_in_at','is_anonymous','banned_until','raw_app_meta_data')),
 'auditPresent',pg_catalog.to_regclass('auth.audit_log_entries') is not null,
 'auditSelect',case when pg_catalog.to_regclass('auth.audit_log_entries') is not null then pg_catalog.has_table_privilege(current_user,'auth.audit_log_entries','SELECT') else false end,
 'auditRlsActive',case when pg_catalog.to_regclass('auth.audit_log_entries') is not null then pg_catalog.row_security_active('auth.audit_log_entries'::regclass) else true end,
 'auditColumns',(select count(*)=2 from pg_catalog.pg_attribute where attrelid=pg_catalog.to_regclass('auth.audit_log_entries') and attnum>0 and not attisdropped and attname in ('payload','created_at'))
 ) as visibility`;
export function usersQuery(request){
 const {selectors,nonce}=request;
 if(!Array.isArray(selectors)||selectors.length<1||selectors.length>2||selectors.some(s=>!hex.test(s))||!hex.test(nonce||''))reject();
 return `with proof as (${VISIBILITY_SQL}), guard as (
 select (visibility->>'role'='supabase_read_only_user'
  and visibility->'readOnly'='true'::jsonb and visibility->'authUsage'='true'::jsonb
  and visibility->'usersPresent'='true'::jsonb and visibility->'usersSelect'='true'::jsonb
  and visibility->'usersRlsActive'='false'::jsonb and visibility->'usersColumns'='true'::jsonb) as users_visible from proof
 ), matches as (
 select id::text as id,email,created_at,email_confirmed_at,last_sign_in_at,is_anonymous,banned_until,raw_app_meta_data->>'provider' as provider
 from auth.users cross join guard where guard.users_visible and email is not null
 and pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.lower(pg_catalog.btrim(email))||':'||'${nonce}','UTF8')),'hex') in (${selectors.map(s=>"'"+s+"'").join(',')}) order by id limit 3
 ) select guard.users_visible,coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(matches) order by matches.id) from matches),'[]'::jsonb) as accounts from guard`;
}
export function auditQuery(accounts){
 if(!Array.isArray(accounts)||accounts.length>2||accounts.some(a=>!uuid.test(a.id)))reject();
 const where=accounts.length?`payload->>'actor_id' in (${accounts.map(a=>"'"+a.id+"'").join(',')})`:'false';
 return `with proof as (${VISIBILITY_SQL}), guard as (
 select (visibility->>'role'='supabase_read_only_user'
  and visibility->'readOnly'='true'::jsonb and visibility->'authUsage'='true'::jsonb
  and visibility->'auditPresent'='true'::jsonb and visibility->'auditSelect'='true'::jsonb
  and visibility->'auditRlsActive'='false'::jsonb and visibility->'auditColumns'='true'::jsonb) as audit_visible from proof
 ), matches as (
 select payload->>'actor_id' as actor_id,payload->>'action' as action,created_at from auth.audit_log_entries cross join guard
 where guard.audit_visible and ${where} order by created_at desc nulls last limit 20
 ) select guard.audit_visible,coalesce((select pg_catalog.jsonb_agg(pg_catalog.to_jsonb(matches) order by matches.created_at desc nulls last) from matches),'[]'::jsonb) as events from guard`;
}
const timestamp=value=>{
 if(value===null)return null;
 if(typeof value!=='string'||value.length>64||!/^\d{4}-\d\d-\d\d[T ]/.test(value)||!Number.isFinite(Date.parse(value)))throw Error('REPORT_RESPONSE_REJECTED');
 return new Date(value).toISOString();
};
async function boundedResponse(response){
 if(!response.ok||Number(response.headers.get('content-length')||0)>131072){await response.body?.cancel().catch(()=>{});throw Error('PROVIDER_READ_UNAVAILABLE');}
 const reader=response.body?.getReader();if(!reader)throw Error('PROVIDER_READ_UNAVAILABLE');
 const chunks=[];let bytes=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;bytes+=value.length;if(bytes>131072)throw Error();chunks.push(value);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch{await reader.cancel().catch(()=>{});throw Error('PROVIDER_READ_UNAVAILABLE');}
}
export async function collectReport(request,{token,fetcher=fetch}={}){
 const report={version:1,project:PROJECT,source:request.sourceSha,status:'unavailable',reason:'credential_unavailable',accounts:[],audit:{status:'not_requested',events:[]}};
 if(typeof token!=='string'||!token.trim())return report;
 let failure='provider_visibility_unavailable';
 const query=async sql=>boundedResponse(await fetcher(`https://api.supabase.com/v1/projects/${PROJECT}/database/query/read-only`,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json',accept:'application/json'},body:JSON.stringify({query:sql,disable_statement_timeout:false}),redirect:'error',signal:AbortSignal.timeout(30000)}));
 try{
  const rows=await query(VISIBILITY_SQL);if(!Array.isArray(rows)||rows.length!==1)throw Error();
  const visibility=rows[0]?.visibility;
  report.visibility={roleConfirmed:visibility?.role==='supabase_read_only_user',readOnlyConfirmed:visibility?.readOnly===true,authUsageConfirmed:visibility?.authUsage===true,usersPresentConfirmed:visibility?.usersPresent===true,usersSelectConfirmed:visibility?.usersSelect===true,usersRlsClearConfirmed:visibility?.usersRlsActive===false,usersColumnsConfirmed:visibility?.usersColumns===true};
  failure='auth_visibility_unproven';
  if(visibility?.role!=='supabase_read_only_user'||visibility.readOnly!==true||visibility.authUsage!==true||visibility.usersPresent!==true||visibility.usersSelect!==true||visibility.usersRlsActive!==false||visibility.usersColumns!==true)return {...report,reason:failure};
  failure='targeted_auth_read_unavailable';
  const guarded=await query(usersQuery(request));
  if(!Array.isArray(guarded)||guarded.length!==1||guarded[0]?.users_visible!==true){return {...report,reason:'auth_visibility_unproven'};}
  const records=guarded[0].accounts;if(!Array.isArray(records)||records.length>2)throw Error();
  const seen=new Set(),seenIds=new Set();
  const accounts=records.map(record=>{
   if(!record||!uuid.test(record.id)||typeof record.email!=='string'||record.email.length>320||!record.email.includes('@')||!(record.is_anonymous===null||typeof record.is_anonymous==='boolean'))throw Error();
   const index=request.selectors.indexOf(fingerprintEmail(record.email,request.nonce));if(index<0||seen.has(index)||seenIds.has(record.id.toLowerCase()))throw Error();seen.add(index);seenIds.add(record.id.toLowerCase());
   return {label:'account_'+(index+1),email:record.email,id:record.id,createdAt:timestamp(record.created_at),emailConfirmedAt:timestamp(record.email_confirmed_at),lastSignInAt:timestamp(record.last_sign_in_at),anonymous:record.is_anonymous,bannedUntil:timestamp(record.banned_until),canonicalProvider:providers.has(record.provider)?record.provider:'unknown'};
  });
  report.accounts=accounts;report.status='complete';delete report.reason;
  if(request.includeAudit){
   report.audit={status:'unavailable',events:[]};
   if(visibility.auditPresent===true&&visibility.auditSelect===true&&visibility.auditRlsActive===false&&visibility.auditColumns===true){
    try{
     const actors=new Map(accounts.map(account=>[account.id.toLowerCase(),account.label]));
     if(actors.size!==accounts.length)throw Error();
     const guardedAudit=await query(auditQuery(accounts));if(!Array.isArray(guardedAudit)||guardedAudit.length!==1||guardedAudit[0]?.audit_visible!==true)throw Error();
     const events=guardedAudit[0].events;if(!Array.isArray(events)||events.length>20)throw Error();
     report.audit={status:'complete',events:events.map(event=>{
      if(!uuid.test(event.actor_id)||!actors.has(event.actor_id.toLowerCase()))throw Error();
      return {accountLabel:actors.get(event.actor_id.toLowerCase()),action:actions.has(event.action)?event.action:'other',createdAt:timestamp(event.created_at)};
     })};
    }catch{/* Optional audit stays explicitly unavailable. */}
   }
  }
  return report;
 }catch{return {...report,status:'unavailable',reason:failure,accounts:[],audit:{status:request.includeAudit?'unavailable':'not_requested',events:[]}};}
}
export function reportAAD({nonce,sourceSha,keyFingerprint}){
 if(!hex.test(nonce||'')||!/^[a-f0-9]{40}$/.test(sourceSha||'')||!hex.test(keyFingerprint||''))reject();
 return Buffer.from(JSON.stringify({version:1,repository:REPOSITORY,project:PROJECT,source:sourceSha,nonce,recipientKey:keyFingerprint}));
}
export function encryptReport(report,request){
 if(request.key?.asymmetricKeyType!=='rsa'||request.key.asymmetricKeyDetails.modulusLength<3072||request.key.asymmetricKeyDetails.modulusLength>8192||createHash('sha256').update(request.key.export({type:'spki',format:'der'})).digest('hex')!==request.keyFingerprint)reject();
 const plain=Buffer.from(JSON.stringify(report),'utf8');if(plain.length>PADDED_BYTES-4)throw Error('REPORT_TOO_LARGE');
 const padded=randomBytes(PADDED_BYTES);padded.writeUInt32BE(plain.length,0);plain.copy(padded,4);
 const key=randomBytes(32),iv=randomBytes(12),aad=reportAAD(request);
 try{
  const cipher=createCipheriv('aes-256-gcm',key,iv);cipher.setAAD(aad);
  const ciphertext=Buffer.concat([cipher.update(padded),cipher.final()]);
  const wrappedKey=publicEncrypt({key:request.key,padding:constants.RSA_PKCS1_OAEP_PADDING,oaepHash:'sha256',oaepLabel:aad},key);
  return {version:1,algorithm:'RSA-OAEP-256+A256GCM',source:request.sourceSha,nonce:request.nonce,keyFingerprint:request.keyFingerprint,iv:iv.toString('base64'),wrappedKey:wrappedKey.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')};
 }finally{key.fill(0);plain.fill(0);padded.fill(0);}
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  if(process.argv.length!==2||process.env.GITHUB_REPOSITORY!==REPOSITORY||process.env.GITHUB_REF!=='refs/heads/main'||process.env.ACCOUNT_REPORT_CONFIRMATION!=='ENCRYPT OWNER ACCOUNT REPORT'||!path.isAbsolute(process.env.RUNNER_TEMP||''))reject();
  const selectors=[process.env.ACCOUNT_REPORT_SELECTOR_1,process.env.ACCOUNT_REPORT_SELECTOR_2].filter(Boolean);
  const request=validateRequest({selectors,nonce:process.env.ACCOUNT_REPORT_NONCE,sourceSha:process.env.GITHUB_SHA,recipientPublicKey:process.env.ACCOUNT_REPORT_PUBLIC_KEY,includeAudit:process.env.ACCOUNT_REPORT_AUDIT==='true'});
  const report=await collectReport(request,{token:process.env.SUPABASE_ACCESS_TOKEN});
  const envelope=encryptReport(report,request),encoded=Buffer.from(JSON.stringify(envelope));
  const directory=await fs.mkdtemp(path.join(process.env.RUNNER_TEMP,'owner-account-ciphertext-'));await fs.chmod(directory,0o700);
  const destination=path.join(directory,'owner-account-report.enc.json');await fs.writeFile(destination,encoded,{mode:0o600,flag:'wx'});
  if(process.env.GITHUB_OUTPUT)await fs.appendFile(process.env.GITHUB_OUTPUT,'artifact_path='+destination+'\n');
  console.log(JSON.stringify({version:1,encryptedReportPrepared:true,source:request.sourceSha,keyFingerprint:request.keyFingerprint,ciphertextSHA256:createHash('sha256').update(encoded).digest('hex')}));
 }catch{console.error('Encrypted owner report preparation failed.');process.exitCode=1;}
}
