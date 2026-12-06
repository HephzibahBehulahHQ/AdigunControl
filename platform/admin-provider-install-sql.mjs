// Fixed installation envelope; private canonical source is supplied only at runtime.
import {createHash} from 'node:crypto';
import {CANONICAL_MIGRATION_SHA256} from './admin-provider-private-handoff.mjs';
export const VENDOR_HISTORY_FINGERPRINT_SQL="select pg_catalog.md5(coalesce(pg_catalog.string_agg(version||':'||coalesce(name,''),',' order by version),'')) as history_fingerprint from supabase_migrations.schema_migrations";
export function installerGate(receipt){
 const required=['readOnly','credentialAvailable','functionMetadataObserved','functionAuthSettingKnown','functionImportMapSettingKnown','functionSourceIdentityObserved','offlinePackageCompatible','schemaMetadataObserved','nativeMembershipTablesObserved','nativeSessionGuardsObserved','nativeCloudPolicyMarkersObserved','adapterRpcInventoryAbsent','productAuditColumnsAbsent','legacyAuditTableObserved','migrationHistoryPresent','migrationHistoryShapeCompatible','migrationTargetVersionChecked','simulatorBaselineHistoryChecked','simulatorBaselineUntracked'];
 const rejected=['adapterRpcInventoryPartial','productAuditColumnsPartial','migrationTargetVersionPresent','simulatorBaselineHistoryPartial','simulatorBaselineVersionsPresent','simulatorBaselineNameMismatch'];
 if(!receipt||receipt.error||required.some(key=>receipt[key]!==true)||rejected.some(key=>receipt[key]!==false))throw Error('PROVIDER_INSTALL_PRECONDITIONS_UNCONFIRMED');
}
export function installationTransaction(bytes,inventory){
 if(!Buffer.isBuffer(bytes)||createHash('sha256').update(bytes).digest('hex')!==CANONICAL_MIGRATION_SHA256)throw Error('PRIVATE_PACKET_HASH_REJECTED');
 const sql=bytes.toString('utf8'),start=sql.indexOf('\nbegin;\n'),end=sql.lastIndexOf('\ncommit;');if(start<0||end<=start||sql.slice(end+8).trim())throw Error('PRIVATE_TRANSACTION_BOUNDARY_REJECTED');
 const guards=[['native_private_guard','adigun_simulator_private.has_verified_session()'],['native_public_guard','public.adigun_simulator_has_verified_product_session()']].map(([label,signature])=>{
  const row=inventory?.functions?.find(item=>item.label===label);if(!row?.present||!/^[a-f0-9]{32}$/.test(row.definitionHash||''))throw Error('NATIVE_SOURCE_IDENTITY_UNCONFIRMED');
  return "if pg_catalog.md5(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure('"+signature+"'))) is distinct from '"+row.definitionHash+"' then raise exception 'Native guard changed';end if;";
 }).join('\n');
 const adapter=['hb_admin_simulator_capabilities()','hb_admin_simulator_account(uuid)','hb_admin_simulator_accounts(integer,integer,uuid)','hb_admin_simulator_sessions(uuid)','hb_admin_simulator_revoke(uuid,uuid,text,uuid,text,text,text)'];
 return "begin;set local lock_timeout='5s';set local statement_timeout='60s';select pg_catalog.pg_advisory_xact_lock(607120610900001);\ndo $install_guard$ begin\n"+guards+
 "\nif "+adapter.map(name=>"pg_catalog.to_regprocedure('public."+name+"') is not null").join(' or ')+" then raise exception 'Adapter already present';end if;"+
 "\nif exists(select 1 from pg_catalog.pg_attribute where attrelid=pg_catalog.to_regclass('public.hb_admin_operations') and attname in ('product_id','target_session_id','affected_sessions') and attnum>0 and not attisdropped) then raise exception 'Partial audit schema';end if;"+
 "\nif exists(select 1 from supabase_migrations.schema_migrations where version in ('20261112221500','20261122165339','20261122165900','20261206180000')) then raise exception 'Manual baseline history changed';end if;"+
 "\nif not exists(select 1 from pg_catalog.pg_class where oid=pg_catalog.to_regclass('public.hb_admin_operations') and relrowsecurity) then raise exception 'Audit baseline missing';end if;end $install_guard$;\n"+sql.slice(start+8,end)+"\nnotify pgrst,'reload schema';\ncommit;";
}
