const ENDPOINT='https://vnckoocsookbaqalybje.supabase.co/functions/v1/hb-admin-accounts';
const previewHost='admin-preview.hephzibahbehulah.com';
const json=(data,status)=>Response.json(data,{status,headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}});
export async function accountGateway(request,env,ctx,fetcher=fetch){
 const url=new URL(request.url);
 if(request.method==='POST'&&request.headers.get('origin')!==url.origin)return json({error:'Origin not allowed'},403);
 if(!['GET','POST'].includes(request.method))return json({error:'Method not allowed'},405);
 if(env.API_LIMITER?.limit&&!(await env.API_LIMITER.limit({key:'admin-accounts:'+(request.headers.get('cf-connecting-ip')||'owner')})).success)return json({error:'Please wait before refreshing again'},429);
 const target=new URL(ENDPOINT);
 if(url.hostname===previewHost){
  target.pathname+='-preview';
  const isolatedRef=env.ADIGUN_PREVIEW_SUPABASE_REF;
  if(isolatedRef){
   const isolatedHost=isolatedRef+'.supabase.co';
   if(typeof isolatedRef!=='string'||!/^[a-z0-9]{20}$/.test(isolatedRef)||isolatedHost===target.hostname)return json({error:'Isolated preview account service is misconfigured'},503);
   target.hostname=isolatedHost;
  }else if(request.method==='POST')return json({error:'Account changes are disabled in preview'},405);
 }
 target.searchParams.set('resource',url.pathname.endsWith('/connectors')?'connectors':url.pathname.endsWith('/sessions')?'sessions':url.pathname.endsWith('/events')?'events':url.pathname.endsWith('/operations')?'operations':'users');
 for(const field of ['page','product','user_id'])if(url.searchParams.has(field))target.searchParams.set(field,url.searchParams.get(field));
 const headers={'cf-access-jwt-assertion':request.headers.get('cf-access-jwt-assertion')||'','content-type':'application/json'};
 try{const result=await fetcher(target,{method:request.method,headers,body:request.method==='POST'?request.body:undefined,redirect:'manual',signal:AbortSignal.timeout(18000),duplex:'half'});if(result.status>=300&&result.status<400)return json({error:'Account service returned an unexpected redirect'},502);return result;}catch{return json({error:'Account service is temporarily unavailable'},503);}
}
