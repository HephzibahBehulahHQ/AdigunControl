import {randomBytes,randomUUID} from 'node:crypto';
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const guard=value=>{if(!value)throw Error('SYNTHETIC_ACCEPTANCE_UNCONFIRMED');};
const quote=value=>{guard(typeof value==='string'&&/^[a-zA-Z0-9@._+ -]+$/.test(value));return "'"+value+"'";};
export function existingApiCredentials(records){
 guard(Array.isArray(records));
 const select=role=>{const values=records.filter(row=>row?.name===role&&typeof row.api_key==='string'&&row.api_key.startsWith('eyJ'));guard(values.length===1);const value=values[0].api_key;let claim;try{claim=JSON.parse(Buffer.from(value.split('.')[1],'base64url').toString('utf8'));}catch{guard(false);}guard(claim.role===role);return value;};
 return {service:select('service_role'),public:select('anon')};
}
export function verifiedSyntheticUser(raw,{email,nonce,started}){
 const user=raw?.user||raw;guard(uuid.test(user?.id||'')&&user.email===email&&email.endsWith('@example.invalid')&&user.app_metadata?.hb_admin_acceptance===nonce&&Date.parse(user.created_at)>=started-60000&&Date.parse(user.created_at)<=Date.now()+60000);
 return {id:user.id.toLowerCase(),email,nonce};
}
function sessionClaims(tokens,user){let claims;try{claims=JSON.parse(Buffer.from(tokens.access_token.split('.')[1],'base64url').toString('utf8'));}catch{guard(false);}guard(claims.sub===user.id&&uuid.test(claims.session_id||''));return {jwt:tokens.access_token,id:claims.session_id.toLowerCase()};}
export async function syntheticSessionAcceptance({management,project,credentials,nonce=randomBytes(32).toString('hex'),persistManifest=async()=>{}}){
 guard(/^[a-f0-9]{64}$/.test(nonce));const started=Date.now(),users=[],requests=[],sessions=[];let testsPassed=false,cleanupVerified=false;
 const service=(endpoint,options={})=>project(endpoint,{...options,key:credentials.service,jwt:credentials.service});
 const member=(endpoint,session,options={})=>project(endpoint,{...options,key:credentials.public,jwt:session.jwt});
 const sql=async query=>management('/database/query',{method:'POST',body:{query,read_only:false,disable_statement_timeout:false}});
 const sqlRead=async query=>management('/database/query/read-only',{method:'POST',body:{query,disable_statement_timeout:false}});
 const reason='Synthetic session acceptance '+nonce;
 const save=()=>persistManifest({nonce,users:users.map(user=>({id:user.id,email:user.email,nonce:user.nonce})),requestIds:requests});
 let failure;
 try{
  for(let index=0;index<2;index++){
   const email='hb-admin-'+nonce.slice(0,32)+'-'+index+'@example.invalid',password=randomBytes(32).toString('hex')+'aA1!';
   const planned={id:randomUUID(),email,nonce};users.push(planned);await save();
   const created=await service('/auth/v1/admin/users',{method:'POST',body:{id:planned.id,email,password,email_confirm:true,app_metadata:{hb_admin_acceptance:nonce}}});
   const user=verifiedSyntheticUser(created,{email,nonce,started});guard(user.id===planned.id);
   for(let n=0;n<(index===0?2:1);n++){
    const token=await project('/auth/v1/token?grant_type=password',{method:'POST',key:credentials.public,body:{email,password}});const session=sessionClaims(token,user);guard(!sessions.some(existing=>existing.id===session.id));sessions.push({...session,user});
   }
  }
  for(const user of users){
   const owned=sessions.filter(session=>session.user.id===user.id),proof=randomBytes(32).toString('hex');
   const userGuard="exists(select 1 from auth.users where id="+quote(user.id)+"::uuid and email="+quote(user.email)+" and raw_app_meta_data->>'hb_admin_acceptance'="+quote(nonce)+")";
   await sql("begin;do $fixture$ begin if not "+userGuard+" then raise exception 'Synthetic identity changed';end if;end $fixture$;insert into adigun_simulator_private.product_accounts(user_id,login_email,password_hash) values("+quote(user.id)+"::uuid,"+quote(user.email)+",extensions.crypt("+quote(proof)+",extensions.gen_salt('bf',12)));insert into adigun_simulator_private.verified_sessions(session_id,user_id,expires_at) select id,user_id,now()+interval '15 minutes' from auth.sessions where user_id="+quote(user.id)+"::uuid and id in ("+owned.map(session=>quote(session.id)+'::uuid').join(',')+");commit;");
  }
  const [first,second,control]=sessions;
  const check=async(session,expected)=>{const value=await member('/rest/v1/rpc/adigun_simulator_has_verified_product_session',session,{method:'POST',body:{}});guard(value===expected);};
  const cloud=async(session,allowed)=>{
   try{await member('/rest/v1/adigun_simulator_cloud_projects',session,{method:'POST',headers:{prefer:'return=minimal'},body:{id:randomUUID(),user_id:session.user.id,document_id:'test-'+randomUUID(),name:'Isolated session acceptance',data:{synthetic:nonce},version:1}});guard(allowed);}
   catch(error){if(allowed||error.providerCode!=='42501')throw error;}
  };
  for(const session of sessions)await check(session,true);await cloud(first,true);
  const revokeBody=(action,session,id)=>({p_user_id:first.user.id,p_session_id:action==='sign_out_session'?session.id:null,p_action:action,p_request_id:id,p_actor_email:'synthetic-controller@example.invalid',p_reason:reason,p_confirmation:(action==='sign_out_session'?'SIGN OUT SESSION ':'SIGN OUT ALL SESSIONS ')+first.user.email+' ON adigun-simulator'+(action==='sign_out_session'?' SESSION '+session.id:'')});
  const rpc=body=>service('/rest/v1/rpc/hb_admin_simulator_revoke',{method:'POST',body});
  const singleId=randomUUID();requests.push(singleId);await save();const body=revokeBody('sign_out_session',first,singleId);
  const results=await Promise.all([rpc(body),rpc(body)]);guard(results.every(result=>result.status==='succeeded'&&result.revoked_sessions===1));
  const audit=await service('/rest/v1/hb_admin_operations?id=eq.'+singleId+'&select=id,status,affected_sessions');guard(Array.isArray(audit)&&audit.length===1&&audit[0].status==='succeeded'&&audit[0].affected_sessions===1);
  await check(first,false);await cloud(first,false);await check(second,true);await cloud(second,true);await check(control,true);
  guard((await member('/auth/v1/user',first)).id===first.user.id);
  try{await rpc(revokeBody('sign_out_all_sessions',first,singleId));guard(false);}catch(error){guard(error.providerCode==='23505');}
  const wrongId=randomUUID();requests.push(wrongId);await save();try{await rpc(revokeBody('sign_out_session',control,wrongId));guard(false);}catch(error){guard(error.providerCode==='42501');}
  for(const session of [first,control,null]){const deniedId=randomUUID();requests.push(deniedId);await save();try{const options={method:'POST',body:revokeBody('sign_out_session',second,deniedId)};if(session)await member('/rest/v1/rpc/hb_admin_simulator_revoke',session,options);else await project('/rest/v1/rpc/hb_admin_simulator_revoke',{...options,key:credentials.public});guard(false);}catch(error){guard(error.providerCode==='42501');}}
  const allId=randomUUID();requests.push(allId);await save();const all=await rpc(revokeBody('sign_out_all_sessions',second,allId));guard(all.status==='succeeded'&&all.revoked_sessions===1);
  await check(first,false);await check(second,false);await cloud(second,false);await check(control,true);await cloud(control,true);guard((await member('/auth/v1/user',second)).id===first.user.id);
  testsPassed=true;
 }catch(error){failure=error;}
 finally{
  try{
   const existing=[];
   for(const user of users){try{const current=verifiedSyntheticUser(await service('/auth/v1/admin/users/'+user.id),{email:user.email,nonce,started});guard(current.id===user.id);existing.push(user);}catch(error){if(error.providerStatus!==404)throw error;}}
   if(existing.length&&requests.length){
    const checks=existing.map(user=>"exists(select 1 from auth.users where id="+quote(user.id)+"::uuid and email="+quote(user.email)+" and raw_app_meta_data->>'hb_admin_acceptance'="+quote(nonce)+")").join(' and ');
    await sql("begin;do $cleanup$ begin if not ("+checks+") then raise exception 'Synthetic cleanup identity changed';end if;end $cleanup$;delete from public.hb_admin_operations where id in ("+requests.map(id=>quote(id)+'::uuid').join(',')+") and target_user_id in ("+existing.map(user=>quote(user.id)+'::uuid').join(',')+") and reason="+quote(reason)+";commit;");
   }
   for(const user of existing)await service('/auth/v1/admin/users/'+user.id,{method:'DELETE'});
   if(users.length){const ids=users.map(user=>quote(user.id)+'::uuid').join(',');const rows=await sqlRead("select (not exists(select 1 from auth.users where id in ("+ids+")) and not exists(select 1 from auth.sessions where user_id in ("+ids+")) and not exists(select 1 from adigun_simulator_private.product_accounts where user_id in ("+ids+")) and not exists(select 1 from adigun_simulator_private.verified_sessions where user_id in ("+ids+")) and not exists(select 1 from public.adigun_simulator_cloud_projects where user_id in ("+ids+")) and not exists(select 1 from public.adigun_simulator_cloud_revisions where user_id in ("+ids+"))"+(requests.length?" and not exists(select 1 from public.hb_admin_operations where id in ("+requests.map(id=>quote(id)+"::uuid").join(",")+") and target_user_id in ("+ids+"))":"")+") as clean");guard(Array.isArray(rows)&&rows.length===1&&rows[0].clean===true);}
   cleanupVerified=true;
  }catch{cleanupVerified=false;}
 }
 const receipt={syntheticSessionTestsPassed:testsPassed,syntheticCleanupVerified:cleanupVerified,realUsersTargeted:false,hostedOwnerProtectionTested:false,emailOtpFlowTested:false,globalAuthSessionPreservationTested:testsPassed,nativeJwtAndRlsTested:testsPassed,concurrentReplayTested:testsPassed,providerAuthAuditRetentionUnchanged:true};
 if(!testsPassed||!cleanupVerified){const error=Error('HOSTED_SYNTHETIC_ACCEPTANCE_UNCONFIRMED');error.acceptanceReceipt=receipt;throw error;}return receipt;
}
