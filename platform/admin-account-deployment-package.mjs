// Offline deployment preparation only. No provider requests, subprocesses or credentials.
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const ROOT=dirname(fileURLToPath(import.meta.url));
const MODULES=Object.freeze(['admin-accounts-core.mjs','admin-product-account-service.mjs','admin-account-session-contracts.mjs','access.mjs']);
const TARGETS=Object.freeze({production:'hb-admin-accounts',preview:'hb-admin-accounts-preview'});
function reject(code){throw new Error(code);}
export function accountFunctionPackageContract({target,metadata,previewAudience}){
 const slug=TARGETS[target];if(!slug)reject('UNSUPPORTED_ACCOUNT_FUNCTION_TARGET');
 if(!metadata||metadata.slug!==slug||metadata.name!==slug||metadata.status!=='ACTIVE'||!Number.isInteger(metadata.version)||metadata.version<1)reject('EXISTING_FUNCTION_IDENTITY_UNCONFIRMED');
 if(typeof metadata.verify_jwt!=='boolean')reject('EXISTING_FUNCTION_AUTH_UNCONFIRMED');
 if(metadata.import_map!==false||metadata.import_map_path)reject('EXISTING_IMPORT_MAP_REQUIRES_REVIEW');
 if(target==='preview'&&!/^[a-f0-9]{64}$/.test(previewAudience||''))reject('EXISTING_PREVIEW_ACCESS_AUDIENCE_REQUIRED');
 return Object.freeze({slug,entrypoint:'index.ts',sourceEntry:target==='preview'?'admin-accounts-preview-entry.ts':'admin-accounts-entry.ts',verifyJwt:metadata.verify_jwt,
  config:'project_id = "admin-account-package"\n\n[functions.'+slug+']\nverify_jwt = '+metadata.verify_jwt+'\nentrypoint = "./functions/'+slug+'/index.ts"\n'});
}
export async function prepareAccountFunctionPackage({directory,target,metadata,previewAudience,sourceDirectory=ROOT}){
 if(typeof directory!=='string'||!directory.trim())reject('PACKAGE_DIRECTORY_REQUIRED');
 const contract=accountFunctionPackageContract({target,metadata,previewAudience});
 let entry=await readFile(join(sourceDirectory,contract.sourceEntry),'utf8');
 if(target==='preview'){
  if(!entry.includes('__PREVIEW_ACCESS_AUDIENCE__'))reject('PREVIEW_ENTRY_TEMPLATE_UNCONFIRMED');
  entry=entry.replace('__PREVIEW_ACCESS_AUDIENCE__',previewAudience);
 }
 const files=await Promise.all(MODULES.map(async name=>[name,await readFile(join(sourceDirectory,name),'utf8')]));
 const destination=resolve(directory);
 // Exclusive root: do not overwrite an existing checkout, config or previous package.
 await mkdir(destination,{mode:0o700});
 const functionDirectory=join(destination,'supabase','functions',contract.slug);
 await mkdir(functionDirectory,{recursive:true,mode:0o700});
 await writeFile(join(destination,'supabase','config.toml'),contract.config,{mode:0o600,flag:'wx'});
 await writeFile(join(functionDirectory,'index.ts'),entry,{mode:0o600,flag:'wx'});
 for(const [name,text]of files)await writeFile(join(functionDirectory,name),text,{mode:0o600,flag:'wx'});
 const receipt={target,files:MODULES.length+2,existingFunctionRequired:true,authSettingPreserved:true,providerRequests:0,credentialsRead:false,secretsModified:false,deployed:false};
 await writeFile(join(destination,'package-receipt.json'),JSON.stringify(receipt,null,2)+'\n',{mode:0o600,flag:'wx'});
 return receipt;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
  const [target,metadataPath,directory,...extra]=process.argv.slice(2);
  if(extra.length||!metadataPath)reject('USAGE_TARGET_METADATA_PACKAGE_DIRECTORY');
  const metadata=JSON.parse(await readFile(metadataPath,'utf8'));
  const result=await prepareAccountFunctionPackage({target,metadata,directory,previewAudience:process.env.ADMIN_PREVIEW_ACCESS_AUDIENCE});
  console.log(JSON.stringify(result));
 }catch{console.error('ACCOUNT_FUNCTION_PACKAGE_NOT_PREPARED');process.exitCode=1;}
}
