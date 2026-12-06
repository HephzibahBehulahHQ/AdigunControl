import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,readFile,rm,stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {accountFunctionPackageContract,prepareAccountFunctionPackage} from './admin-account-deployment-package.mjs';
const metadata={slug:'hb-admin-accounts',name:'hb-admin-accounts',status:'ACTIVE',version:1,verify_jwt:false,import_map:false};
test('offline package preserves explicit existing auth value and blocks missing or foreign metadata',()=>{
 for(const value of [true,false])assert.equal(accountFunctionPackageContract({target:'production',metadata:{...metadata,verify_jwt:value}}).verifyJwt,value);
 for(const patch of [{verify_jwt:undefined},{slug:'other-function'},{name:'Different display name'},{status:'REMOVED'},{import_map:true},{import_map:undefined},{import_map_path:'old-map.json'}])assert.throws(()=>accountFunctionPackageContract({target:'production',metadata:{...metadata,...patch}}));
 assert.throws(()=>accountFunctionPackageContract({target:'arbitrary',metadata}));
});
test('preview package needs its exact existing Access audience and retains preview test-account guards',async()=>{
 const parent=await mkdtemp(join(tmpdir(),'admin-function-package-'));
 try{
  const preview={...metadata,slug:'hb-admin-accounts-preview',name:'hb-admin-accounts-preview'};
  assert.throws(()=>accountFunctionPackageContract({target:'preview',metadata:preview}));
  const directory=join(parent,'prepared');const result=await prepareAccountFunctionPackage({directory,target:'preview',metadata:preview,previewAudience:'a'.repeat(64)});
  assert.equal(result.deployed,false);assert.equal(result.providerRequests,0);assert.equal(result.credentialsRead,false);
  const entry=await readFile(join(directory,'supabase/functions/hb-admin-accounts-preview/index.ts'),'utf8');
  assert.match(entry,/readOnly:!isolatedPreview,isolatedPreview/);assert.match(entry,new RegExp('a'.repeat(64)));assert.doesNotMatch(entry,/__PREVIEW_ACCESS_AUDIENCE__/);
  assert.equal((await stat(join(directory,'supabase/config.toml'))).mode&0o777,0o600);
  const core=await readFile(join(directory,'supabase/functions/hb-admin-accounts-preview/admin-accounts-core.mjs'),'utf8');assert.match(core,/ADIGUN_PREVIEW_TEST_ACCOUNT_ID/);
  await assert.rejects(prepareAccountFunctionPackage({directory,target:'preview',metadata:preview,previewAudience:'a'.repeat(64)}),e=>e.code==='EEXIST');
 }finally{await rm(parent,{recursive:true,force:true});}
});
test('production offline bundle includes every local dependency and no deployment/secret operation',async()=>{
 const parent=await mkdtemp(join(tmpdir(),'admin-function-package-'));
 try{
  const directory=join(parent,'prepared');const result=await prepareAccountFunctionPackage({directory,target:'production',metadata});assert.equal(result.secretsModified,false);
  const config=await readFile(join(directory,'supabase/config.toml'),'utf8');assert.match(config,/verify_jwt = false/);assert.doesNotMatch(config,/SUPABASE|token|password/);
  for(const name of ['admin-accounts-core.mjs','admin-product-account-service.mjs','admin-account-session-contracts.mjs','access.mjs'])assert.ok((await stat(join(directory,'supabase/functions/hb-admin-accounts',name))).isFile());
 }finally{await rm(parent,{recursive:true,force:true});}
});
