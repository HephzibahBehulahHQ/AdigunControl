import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
const PROJECT='vnckoocsookbaqalybje';
const SCHEMA_HASH='6c863141501c058011fe27245e71e43337a1a0dadc7b18bdf6855bcea7993f2c';
const BASE='https://api.supabase.com/v1/projects/'+PROJECT;
export const ABSENCE_SQL="select pg_catalog.to_regnamespace('adigunoscilloscope_private') is null as schema_absent, not exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and pg_catalog.left(p.proname,19)='adigunoscilloscope_') as functions_absent";
export async function prototypeSource(){return readFile(new URL('./product-account-prototype/adigunoscilloscope.sql',import.meta.url),'utf8');}
export function rollbackProbeSQL(source){
 if(typeof source!=='string'||createHash('sha256').update(source).digest('hex')!==SCHEMA_HASH)throw Error('PROTOTYPE_SCHEMA_SOURCE_REJECTED');
 return `do $product_probe$
declare first_lease jsonb; replay jsonb; i integer;
begin
 perform pg_catalog.set_config('lock_timeout','2s',true);
 if not pg_catalog.pg_try_advisory_xact_lock(607120612000001) then raise exception using errcode='P7997',message='Product probe busy';end if;
 if pg_catalog.to_regnamespace('adigunoscilloscope_private') is not null or exists(select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and pg_catalog.left(p.proname,19)='adigunoscilloscope_') then raise exception using errcode='P7997',message='Product namespace already exists';end if;
 execute $product_schema$${source}$product_schema$;
 -- A known fixture proof exists ONLY inside this deliberately aborted transaction.
 insert into adigunoscilloscope_private.account_worker_key(singleton,proof_hash) values(true,pg_catalog.sha256(pg_catalog.convert_to(pg_catalog.repeat('a',72),'UTF8')));
 if public.adigunoscilloscope_guest_trial_status(pg_catalog.repeat('b',72),pg_catalog.repeat('c',64),true) is not null then raise exception 'Wrong proof accepted';end if;
 if public.adigunoscilloscope_guest_trial_status(pg_catalog.repeat('a',72),pg_catalog.repeat('c',64),false) is not null then raise exception 'Read issued trial';end if;
 first_lease:=public.adigunoscilloscope_guest_trial_status(pg_catalog.repeat('a',72),pg_catalog.repeat('c',64),true);
 if first_lease is null or (first_lease->>'expiresAt')::bigint-(first_lease->>'startedAt')::bigint<>240000 then raise exception 'Invalid exact deadline';end if;
 replay:=public.adigunoscilloscope_guest_trial_status(pg_catalog.repeat('a',72),pg_catalog.repeat('c',64),true);
 if replay->>'expiresAt' is distinct from first_lease->>'expiresAt' then raise exception 'Repeated claim extended trial';end if;
 update adigunoscilloscope_private.guest_trials set started_ms=pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp())*1000)::bigint-240001 where installation_key=pg_catalog.repeat('c',64);
 first_lease:=public.adigunoscilloscope_guest_trial_status(pg_catalog.repeat('a',72),pg_catalog.repeat('c',64),false);
 replay:=public.adigunoscilloscope_guest_trial_status(pg_catalog.repeat('a',72),pg_catalog.repeat('c',64),true);
 if (replay->>'expiresAt')::bigint>(replay->>'serverNow')::bigint or replay->>'expiresAt' is distinct from first_lease->>'expiresAt' then raise exception 'Expired claim restarted';end if;
 for i in 1..120 loop
  if public.adigunoscilloscope_account_rate_limit(pg_catalog.repeat('a',72),'guest:edge-global') is not true then raise exception 'Limiter rejected early';end if;
 end loop;
 if public.adigunoscilloscope_account_rate_limit(pg_catalog.repeat('a',72),'guest:edge-global') is not false then raise exception 'Limiter did not bound requests';end if;
 if exists(select 1 from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid=c.relnamespace where n.nspname='adigunoscilloscope_private' and c.relkind='r' and not c.relrowsecurity) then raise exception 'RLS missing';end if;
 if pg_catalog.has_table_privilege('anon','adigunoscilloscope_private.guest_trials','SELECT') or pg_catalog.has_table_privilege('authenticated','adigunoscilloscope_private.product_accounts','SELECT') then raise exception 'Private records exposed';end if;
 -- ALWAYS abort the entire DO statement, including every schema, grant and fixture.
 raise exception using errcode='P7998',message='EXPECTED_PRODUCT_ACCOUNT_ROLLBACK';
end $product_probe$;`;
}
async function payload(response){
 const text=await response.text();if(Buffer.byteLength(text)>524288)throw Error('PROBE_RESPONSE_UNAVAILABLE');
 try{return JSON.parse(text);}catch{throw Error('PROBE_RESPONSE_UNAVAILABLE');}
}
export async function probeProductAccountSchema({token,fetcher=fetch,source,projectRef=PROJECT}={}){
 if(projectRef!==PROJECT)throw Error('PROBE_TARGET_REJECTED');
 const receipt={credentialAvailable:typeof token==='string'&&token.length>0,providerRequests:0,transactionProbeAttempted:false,expectedRollbackObserved:false,namespaceAbsenceVerified:false,realUsersTargeted:false,functionsDeployed:false,secretsInstalled:false,readyForClientIntegration:false};
 if(!receipt.credentialAvailable)return {...receipt,error:'MANAGEMENT_CREDENTIAL_UNAVAILABLE'};
 const query=rollbackProbeSQL(source??await prototypeSource());
 const headers={authorization:'Bearer '+token,'content-type':'application/json'};
 async function absence(){receipt.providerRequests++;const r=await fetcher(BASE+'/database/query/read-only',{method:'POST',headers,body:JSON.stringify({query:ABSENCE_SQL}),redirect:'error',signal:AbortSignal.timeout(20000)});const rows=await payload(r);if(!r.ok||!Array.isArray(rows)||rows.length!==1||rows[0].schema_absent!==true||rows[0].functions_absent!==true)throw Error('PROBE_NAMESPACE_NOT_CONFIRMED_ABSENT');}
 try{
  await absence();receipt.transactionProbeAttempted=true;receipt.providerRequests++;
  const response=await fetcher(BASE+'/database/query',{method:'POST',headers,body:JSON.stringify({query,read_only:false,disable_statement_timeout:false}),redirect:'error',signal:AbortSignal.timeout(30000)});
  const result=await payload(response);
  const code=result?.code ?? result?.error?.code ?? (typeof result?.message==='string' ? /\bERROR:\s+([A-Z0-9]{5}):/.exec(result.message)?.[1] : undefined);
  receipt.expectedRollbackObserved=!response.ok&&code==='P7998';
  if(typeof code==='string'&&/^[A-Z0-9]{5}$/.test(code))receipt.providerSQLState=code;
  await absence();receipt.namespaceAbsenceVerified=true;
  if(!receipt.expectedRollbackObserved)receipt.error='PROTOTYPE_SCHEMA_NOT_VALIDATED';
  receipt.persistentSchemaChanges=false;
  return receipt;
 }catch{return {...receipt,error:'PROBE_OR_ROLLBACK_UNCONFIRMED'};}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const receipt=await probeProductAccountSchema({token:process.env.SUPABASE_ACCESS_TOKEN});console.log(JSON.stringify(receipt,null,2));
 if(!receipt.expectedRollbackObserved||!receipt.namespaceAbsenceVerified)process.exitCode=1;
}
