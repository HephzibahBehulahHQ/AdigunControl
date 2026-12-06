import {verifyCloudflareAccessJwt} from './access.mjs';
import {productAccountRequest,ACCOUNT_CONNECTOR_KEYS} from './admin-product-account-service.mjs';
const OWNER='isaacadigunoluwole@gmail.com';
const PROTECTED=new Set([OWNER,'adminhephzibahbehulah@gmail.com']);
const ACCESS={ADIGUN_ACCESS_TEAM_DOMAIN:'https://wispy-salad-ae7d.cloudflareaccess.com',ADIGUN_ACCESS_AUD:'726c315523aa5e026b1187fac0c0ddf15605f2e838bfd1ea120333b4fb9c6ffd',ADIGUN_ADMIN_EMAIL:OWNER};
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const account=u=>({id:u.id,email:u.email||'',created_at:u.created_at,last_sign_in_at:u.last_sign_in_at,email_confirmed_at:u.email_confirmed_at,banned_until:u.banned_until,owner:PROTECTED.has(String(u.email||'').toLowerCase())});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const operations='/rest/v1/hb_admin_operations';
const messageFor=action=>action==='pause_login_24h'?'New sign-ins are paused for 24 hours. Existing access tokens can remain valid until expiry.':'New sign-ins are allowed.';
export function createAccountService({readEnv,readRoles=()=>undefined,verify=verifyCloudflareAccessJwt,fetcher=fetch,accessAudience=ACCESS.ADIGUN_ACCESS_AUD,readOnly=false,isolatedPreview=false}){
 return async function(request){
  if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405);
  const identity=await verify(request,{...ACCESS,ADIGUN_ACCESS_AUD:accessAudience,ADIGUN_ADMIN_ROLES:readRoles()});
  if(!identity.ok)return json({error:'Account operator authentication required'},401);
  const role=identity.identity?.role||'Owner';
  if(role!=='Owner'&&role!=='Operator')return json({error:'Account operator role required'},403);
  if(readOnly&&request.method!=='GET')return json({error:'Account changes are disabled in preview'},405);
  const url=new URL(request.url),resource=url.searchParams.get('resource')||'users';
  const product=url.searchParams.get('product')||'shared-auth';
  if(!ACCOUNT_CONNECTOR_KEYS.includes(product))return json({error:'Unknown account connector'},400);
  const project=readEnv('SUPABASE_URL');let secret;
  let testAccountId=null;
  if(isolatedPreview){
   const ref=readEnv('ADIGUN_ISOLATED_PREVIEW_REF');
   testAccountId=readEnv('ADIGUN_PREVIEW_TEST_ACCOUNT_ID')?.toLowerCase();
   if(!/^[a-z0-9]{20}$/.test(ref||'')||ref==='vnckoocsookbaqalybje'||project!=='https://'+ref+'.supabase.co'||!uuid.test(testAccountId||'')){
    return json({error:'Isolated preview account service is misconfigured'},503);
   }
  }
  try{secret=JSON.parse(readEnv('SUPABASE_SECRET_KEYS')||'{}').default||readEnv('SUPABASE_SERVICE_ROLE_KEY');}catch{return json({error:'Account administration is not configured'},503);}
  if(!project||!secret)return json({error:'Account administration is not configured'},503);
  const headers={apikey:secret,'content-type':'application/json'};if(!secret.startsWith('sb_secret_'))headers.authorization='Bearer '+secret;
  async function api(path,options={}){const result=await fetcher(project+path,{...options,headers:{...headers,...options.headers},redirect:'manual',signal:AbortSignal.timeout(12000)});let data;try{data=await result.json();}catch{data=null;}if(!result.ok)throw Object.assign(Error('Account provider request failed'),{status:result.status});return data;}
  try{
   const productResult=await productAccountRequest({request,api,identity:{role,email:identity.identity?.email||OWNER},testAccountId,readOnly});
   if(productResult)return productResult;
   if(resource==='sessions')return json({product:'shared-auth',error:'Session listing is unavailable for the legacy shared Auth connector.'},409);
   if(request.method==='GET'){
    if(testAccountId){
     if(resource==='users'){
      const user=account(await api('/auth/v1/admin/users/'+testAccountId));
      if(user.id!==testAccountId||user.owner)return json({error:'Preview account is unavailable'},403);
      return json({product:'shared-auth',scope:'shared-auth-project',coverage:'Registered users in the configured shared Auth project; not a product-specific user or session inventory.',users:[user],page:1,total:1,isolated_preview_writes:true});
     }
     if(resource==='operations')return json({product:'shared-auth',operations:await api(operations+'?product_id=eq.shared-auth&target_user_id=eq.'+testAccountId+'&select=id,created_at,actor_email,target_user_id,action,reason,status&order=created_at.desc&limit=50')});
     if(resource==='events')return json({events:await api('/rest/v1/hb_admin_auth_events?actor_id=eq.'+testAccountId+'&select=id,created_at,action,actor_id,actor_email,ip_address&order=created_at.desc&limit=100')});
     return json({error:'Unknown resource'},404);
    }
    if(resource==='users'){const page=Number(url.searchParams.get('page')||1);if(!Number.isInteger(page)||page<1||page>10000)return json({error:'Invalid page'},400);const data=await api('/auth/v1/admin/users?page='+page+'&per_page=50');return json({product:'shared-auth',scope:'shared-auth-project',coverage:'Registered users in the configured shared Auth project; restrictions may affect multiple products. Existing access tokens can remain valid until expiry.',users:(data.users||[]).map(account),page,next_page:data.next_page||null,last_page:data.last_page||null,total:data.total??null});}
    if(resource==='events')return json({events:await api('/rest/v1/hb_admin_auth_events?select=id,created_at,action,actor_id,actor_email,ip_address&order=created_at.desc&limit=100'),coverage:'Supabase authentication audit events. Cloudflare edge denials and failed-password attempts may require provider logs. Review signals are not proof of abuse.'});
    if(resource==='operations')return json({product:'shared-auth',operations:await api('/rest/v1/hb_admin_operations?product_id=eq.shared-auth&select=id,created_at,actor_email,target_user_id,action,reason,status&order=created_at.desc&limit=50')});
    return json({error:'Unknown resource'},404);
   }
   if(resource!=='users')return json({error:'Method not allowed'},405);
   if(Number(request.headers.get('content-length')||0)>4096)return json({error:'Request too large'},413);
   const text=await request.text();if(text.length>4096)return json({error:'Request too large'},413);
   let body;try{body=JSON.parse(text);}catch{return json({error:'Invalid JSON'},400);}
   if(body?.product!==undefined&&body.product!=='shared-auth')return json({error:'Account connector does not match request'},400);
   if(!body||!uuid.test(body.user_id||'')||!['pause_login_24h','allow_login'].includes(body.action))return json({error:'Invalid account action'},400);
   if(body.request_id!==undefined&&!uuid.test(body.request_id||''))return json({error:'Invalid operation request ID'},400);
   const targetId=body.user_id.toLowerCase();
   if(testAccountId&&targetId!==testAccountId)return json({error:'Only the designated preview test account can be changed'},403);
   const targetPath='/auth/v1/admin/users/'+targetId;
   const user=await api(targetPath);if(account(user).owner)return json({error:'The owner account is protected from this action'},403);
   const reason=typeof body.reason==='string'?body.reason.trim():'';if(reason.length<10||reason.length>500)return json({error:'Provide an audit reason of 10 to 500 characters'},400);
   const confirmation=(body.action==='pause_login_24h'?'PAUSE LOGIN ':'ALLOW LOGIN ')+String(user.email||'').trim();if(body.confirmation!==confirmation)return json({error:'Confirmation must name the exact action and account email'},400);
   const actorEmail=String(identity.identity?.email||OWNER).trim().toLowerCase();if((role==='Owner'&&!PROTECTED.has(actorEmail))||(role==='Operator'&&!identity.identity?.email))return json({error:'Account operator authentication required'},401);
   const requestId=body.request_id?.toLowerCase()||crypto.randomUUID();
   const auditPath=operations+'?id=eq.'+requestId;
   const audit=await api(operations+'?on_conflict=id',{
    method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},
    body:JSON.stringify({id:requestId,actor_email:actorEmail,target_user_id:targetId,action:body.action,reason,status:'requested'})
   });
   if(Array.isArray(audit)&&audit.length===0){
    const [previous]=await api(auditPath+'&select=actor_email,target_user_id,action,reason,status');
    if(!previous||previous.actor_email!==actorEmail||previous.target_user_id!==targetId||previous.action!==body.action||previous.reason!==reason){
     return json({error:'Operation ID was already used for a different request'},409);
    }
    if(previous.status==='succeeded')return json({request_id:requestId,status:'succeeded',message:'This operation already succeeded. Refresh the account to see its current state.'});
    if(previous.status==='failed')return json({request_id:requestId,error:'This operation failed. Review the account before starting a new operation.'},409);
    return json({request_id:requestId,error:'The operation is pending or its outcome is unconfirmed. Review the audit log before starting a new operation.'},409);
   }
   if(audit?.[0]?.id!==requestId)throw Error('Audit recording failed');
   let updated;
   const finalize=status=>api(auditPath,{method:'PATCH',body:JSON.stringify({status})});
   const unconfirmed=()=>json({request_id:requestId,error:'Account change could not be confirmed. Check the account and audit log before starting a new operation.'},502);
   try{updated=await api(targetPath,{method:'PUT',body:JSON.stringify({ban_duration:body.action==='pause_login_24h'?'24h':'none'})});}
   catch(error){
    if(![400,401,403,404,422].includes(error.status))return unconfirmed();
    await finalize('failed').catch(()=>{});
    return json({request_id:requestId,error:'Account provider rejected the operation'},502);
   }
   const banUntil=Date.parse(updated?.banned_until);
   const verifiedState=body.action==='pause_login_24h'
    ?banUntil>Date.now()
    :updated?.banned_until==null||(Number.isFinite(banUntil)&&banUntil<=Date.now());
   if(updated?.id!==targetId||!verifiedState)return unconfirmed();
   let auditWarning;
   try{await finalize('succeeded');}catch{auditWarning='The account change succeeded, but the audit entry could not be finalized. Review the requested operation before retrying.';}
   return json({product:'shared-auth',scope:'shared-auth-project',coverage:'This restriction affects the configured shared Auth user, potentially across multiple products; existing access tokens remain valid until expiry.',account:account(updated),request_id:requestId,status:'succeeded',audit_warning:auditWarning,message:messageFor(body.action)});
  }catch(error){return json({error:'Account provider request failed',provider_status:Number.isInteger(error.status)?error.status:undefined},502);}
 };
}
