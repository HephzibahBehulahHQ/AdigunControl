import {productConnectorCapabilities, validateProductAccountAction, productSessionRecord} from './admin-account-session-contracts.mjs';
const PRODUCT='adigun-simulator';
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PROTECTED=new Set(['isaacadigunoluwole@gmail.com','adminhephzibahbehulah@gmail.com']);
const json=(data,status=200)=>Response.json(data,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
const candidates=Object.freeze([
 ['adigun-aibible','Adigun-AiBible','cookie-revocation-incomplete'],['adigun-ai-autocad','AdigunAiAutoCad','cookie-revocation-incomplete'],
 ['adigun-bible','AdigunBible','cookie-revocation-incomplete'],['adigun-cabin-lighting','AdigunCabinLighting','not-connected'],
 ['adigun-drawsheet','AdigunDrawSheet','no-native-account'],['adigun-electrocad','AdigunElectroCAD','not-connected'],
 ['adigun-games-bank','AdigunGamesBank','cookie-revocation-incomplete'],['adigun-iot','AdigunIoT','no-native-account'],
 ['adigun-light-design','AdigunLightDesign','not-connected'],['adigun-multi-editor','AdigunMultiEditor','no-native-account'],
 ['adigun-power-lab','AdigunPowerLab','cookie-revocation-incomplete'],['adigun-sps','AdigunSPs','not-connected'],
 ['adigun-token-calculator','AdigunTokenCalculator','cookie-revocation-incomplete'],['adigun-eplan-ai','adigunEplanAI','not-connected'],
 ['adigun-free-doc-editor','adigunFreeDocEditor','cookie-revocation-incomplete']
]);
export const ACCOUNT_CONNECTOR_KEYS=Object.freeze(['shared-auth',PRODUCT,...candidates.map(([product])=>product)]);
const coverage='Product membership and recorded sessions only, not current device presence. Existing independent bearer-token consumers may retain access until expiry.';
const unavailable=()=>json({product:PRODUCT,error:'Product account/session connector is not deployed or its capabilities could not be verified.',status:'unavailable'},503);
const rpc=(api,name,args={})=>api('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(args)});
export async function simulatorConnector(api,{readOnly=false,testAccountId=null}={}){
 const base={product:PRODUCT,label:'AdigunSimulator',scope:'product-membership',configured:false,verified:false};
 const unavailableCoverage=()=>({...productConnectorCapabilities(base),readOnly:true,mutationAvailability:{allowed:false,scope:'disabled'}});
 try{
  const data=await rpc(api,'hb_admin_simulator_capabilities');
  const row=Array.isArray(data)&&data.length===1?data[0]:null;
  if(row?.version!==1||row.product!==PRODUCT||row.scope!=='product-membership'||row.list_accounts!==true||row.list_sessions!==true||row.sign_out_session!==true||row.sign_out_all_sessions!==true)return unavailableCoverage();
  return {...productConnectorCapabilities({...base,configured:true,verified:true,enforcesSessionOnSensitiveRequests:true,
   capabilities:{listAccounts:true,listSessions:true,pauseLogin:false,signOutSession:true,signOutAllSessions:true}}),readOnly,mutationAvailability:{allowed:!readOnly,scope:readOnly?'disabled':testAccountId?'isolated-test-account':'production-product-membership'}};
 }catch{return unavailableCoverage();}
}
function accountRecord(value){
 if(!value||!UUID.test(value.id||'')||value.product!==PRODUCT||value.verifiedMembership!==true||typeof value.email!=='string'||!value.email.trim()||value.email.length>254)return null;
 const date=value=>typeof value==='string'&&Number.isFinite(Date.parse(value))?value:null;
 return {id:value.id.toLowerCase(),email:value.email,product:PRODUCT,verifiedMembership:true,owner:value.owner===true||PROTECTED.has(value.email.trim().toLowerCase()),
  created_at:date(value.created_at),last_sign_in_at:date(value.last_sign_in_at)};
}
export async function productAccountRequest({request,api,identity,testAccountId=null,readOnly=false}){
 const url=new URL(request.url),resource=url.searchParams.get('resource')||'users';
 const product=url.searchParams.get('product')||'shared-auth';
 if(!ACCOUNT_CONNECTOR_KEYS.includes(product))return json({error:'Unknown account connector'},400);
 if(resource==='connectors'){
  if(request.method!=='GET')return json({error:'Method not allowed'},405);
  const simulator=await simulatorConnector(api,{readOnly,testAccountId});
  return json({connectors:[{product:'shared-auth',label:'Shared Auth project (legacy)',status:'configured',scope:'shared-auth-project',
   readOnly,mutationAvailability:{allowed:!readOnly,scope:readOnly?'disabled':testAccountId?'isolated-test-account':'shared-auth-project'},capabilities:{listAccounts:true,listSessions:false,pauseLogin:true,signOutSession:false,signOutAllSessions:false},
   coverage:'Registered users in the configured shared Auth project. Login restrictions can affect multiple products; existing access tokens remain valid until expiry.'},simulator,
   ...candidates.map(([product,label,status])=>({product,label,status,scope:null,readOnly:true,mutationAvailability:{allowed:false,scope:'disabled'},capabilities:{listAccounts:false,listSessions:false,pauseLogin:false,signOutSession:false,signOutAllSessions:false},coverage:status==='cookie-revocation-incomplete'?'Native application cookie revocation is incomplete; no verified Admin adapter.':'No verified Admin account adapter. Source inventory is not live connectivity.'}))],coverage:'Each connector has independent coverage. Unsupported products have no inferred user or session counts.'});
 }
 if(product==='shared-auth')return null;
 if(product!==PRODUCT)return json({product,status:'unavailable',error:'This product has no verified account administration adapter.'},503);
 const connector=await simulatorConnector(api,{readOnly,testAccountId});
 if(connector.status!=='verified')return unavailable();
 const readUsers=async()=>{
  const page=Number(url.searchParams.get('page')||1);if(!Number.isInteger(page)||page<1||page>10000)throw Object.assign(Error('Invalid page'),{status:400});
  const values=await rpc(api,'hb_admin_simulator_accounts',{p_limit:50,p_offset:(page-1)*50,p_test_user:testAccountId});
  if(!Array.isArray(values)||values.length>50)throw Error('Invalid product account response');
  const users=values.map(accountRecord);if(users.some(value=>!value)||testAccountId&&users.some(value=>value.id!==testAccountId))throw Error('Invalid product membership');
  return {users,page,next_page:values.length===50?page+1:null,total:null};
 };
 try{
  if(request.method==='GET'){
   if(resource==='users')return json({...await readUsers(),product:PRODUCT,coverage,isolated_preview_writes:Boolean(testAccountId&&!readOnly)});
   if(resource==='operations'){
    const path='/rest/v1/hb_admin_operations?product_id=eq.'+PRODUCT+(testAccountId?'&target_user_id=eq.'+testAccountId:'')+'&select=id,created_at,actor_email,target_user_id,target_session_id,product_id,action,reason,status,affected_sessions&order=created_at.desc&limit=50';
    return json({product:PRODUCT,operations:await api(path),coverage:'Product-specific account action records.'});
   }
   if(resource==='sessions'){
    const userId=url.searchParams.get('user_id')?.toLowerCase();if(!UUID.test(userId||''))return json({error:'Valid product account ID required'},400);
    if(testAccountId&&testAccountId!==userId)return json({error:'Only the designated preview test account is available'},403);
    const values=await rpc(api,'hb_admin_simulator_sessions',{p_user_id:userId});
    if(!Array.isArray(values)||values.length>100)throw Error('Invalid session response');
    const sessions=values.map(value=>productSessionRecord(value,{product:PRODUCT,userId}));if(sessions.some(value=>!value))throw Error('Invalid session membership');
    return json({product:PRODUCT,user_id:userId,sessions,coverage,truncated:sessions.length===100});
   }
   return json({error:'Product resource unavailable'},404);
  }
  if(readOnly)return json({error:'Product account changes are disabled in preview'},405);
  if(resource!=='users')return json({error:'Method not allowed'},405);
  if(Number(request.headers.get('content-length')||0)>4096)return json({error:'Request too large'},413);
  const text=await request.text();if(text.length>4096)return json({error:'Request too large'},413);
  let body;try{body=JSON.parse(text);}catch{return json({error:'Invalid JSON'},400);}
  if(body?.product!==PRODUCT||!UUID.test(body.user_id||''))return json({error:'Invalid product account action'},400);
  if(testAccountId&&body.user_id.toLowerCase()!==testAccountId)return json({error:'Only the designated preview test account can be changed'},403);
  const values=await rpc(api,'hb_admin_simulator_account',{p_user_id:body.user_id.toLowerCase()});
  if(!Array.isArray(values)||values.length!==1)return json({error:'Product membership unconfirmed'},403);
  const account=accountRecord(values[0]);
  // The SQL RPC checks membership again inside the same transaction as the write.
  if(!UUID.test(body.request_id||''))return json({error:'Valid operation request ID required'},400);
  const prior=await api('/rest/v1/hb_admin_operations?id=eq.'+body.request_id.toLowerCase()+'&select=id,actor_email,target_user_id,target_session_id,product_id,action,reason,status,affected_sessions');
  if(!Array.isArray(prior)||prior.length>1)throw Error('Operation state unavailable');
  const priorOperation=prior.length?{...prior[0],product:prior[0].product_id,request_id:prior[0].id}:null;
  const sessions=!priorOperation&&body.action==='sign_out_session'?await rpc(api,'hb_admin_simulator_sessions',{p_user_id:body.user_id.toLowerCase()}):[];
  const op=validateProductAccountAction({body,actor:identity,connector:{...connector,configured:true,verified:true},account,sessions,priorOperation});
  const result=await rpc(api,'hb_admin_simulator_revoke',{p_user_id:op.target_user_id,p_session_id:op.target_session_id,p_action:op.action,p_request_id:op.request_id,p_actor_email:op.actor_email,p_reason:op.reason,p_confirmation:body.confirmation});
  if(!result||result.product!==PRODUCT||result.request_id!==op.request_id||result.status!=='succeeded'||!Number.isInteger(result.revoked_sessions)||result.revoked_sessions<0)throw Error('Product session change unconfirmed');
  return json({product:PRODUCT,request_id:op.request_id,status:'succeeded',revoked_sessions:result.revoked_sessions,message:'The selected product session access was revoked. New sign-ins remain allowed.',coverage});
 }catch(error){
  if(error.code&&Number.isInteger(error.status))return json({error:error.code,product:PRODUCT},error.status);
  if(error.status===400)return json({error:'Invalid account query'},400);
  return json({product:PRODUCT,error:request.method==='GET'?'Product account data unavailable.':'Product session change could not be confirmed. Review its audit entry before retrying.',status:'unconfirmed'},502);
 }
}
