// Proposed profiles only. Generating a file does not authorise a deployment.
export const adminDeployments = Object.freeze({
  preview:Object.freeze({name:'adigun-control-preview',host:'admin-preview.hephzibahbehulah.com',sandbox:'adigun-control-preview-sandbox'}),
  production:Object.freeze({name:'adigun-control',host:'admin.hephzibahbehulah.com',sandbox:'adigun-control-production-sandbox'})
});
export function adminDeploymentConfiguration(base,target,{route=false}={}) {
  if(!Object.hasOwn(adminDeployments,target))throw Error('Unknown Admin deployment profile');
  if(base?.assets?.binding!=='ASSETS'||base.assets.run_worker_first!==true)throw Error('Admin assets must always run through the authenticated Worker first');
  const config=structuredClone(base),profile=adminDeployments[target];
  config.name=profile.name;
  config.vars={...config.vars,ADIGUN_ADMIN_HOST:profile.host};
  config.containers=config.containers.map(container=>container.class_name==='Sandbox'?{...container,name:profile.sandbox}:container);
  if(target==='production') {
    // The deployed production Worker has no preview approval ledger or audit-account variable.
    // Do not create a new stateful class/migration or copy preview-only capabilities into it.
    config.main='backend/workers/worker-admin-production.mjs';
    delete config.vars.ADIGUN_CLOUDFLARE_ACCOUNT_ID;
    config.durable_objects.bindings=config.durable_objects.bindings.filter(binding=>{
      if(binding.name!=='ADMIN_APPROVALS')return true;
      if(binding.class_name!=='AdminApprovalLedger'||binding.script_name)throw Error('Review the approval binding profile before production generation');
      return false;
    });
    config.migrations=config.migrations.filter(migration=>{
      if(!JSON.stringify(migration).includes('AdminApprovalLedger'))return true;
      const keys=Object.keys(migration).sort();
      if(keys.join(',')!=='new_sqlite_classes,tag'||migration.tag!=='adigun-approvals-v1'||migration.new_sqlite_classes?.length!==1||migration.new_sqlite_classes[0]!=='AdminApprovalLedger')throw Error('Review the approval migration history before production generation');
      return false;
    });
  }
  config.routes=route?[{pattern:profile.host,custom_domain:true}]:[];
  config.workers_dev=false;
  config.preview_urls=false;
  return config;
}
