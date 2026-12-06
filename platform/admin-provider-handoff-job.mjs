// Prepare-only recipient job. No Supabase client, provider credential or SQL executor.
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {generateProviderHandoff,validateHandoffContext,openCanonicalMigration} from './admin-provider-private-handoff.mjs';
const repository='HephzibahBehulahHQ/AdigunControl';
const packetPath='handoff/provider-packet.json';
const fail=()=>{throw Error('PRIVATE_HANDOFF_NOT_PREPARED');};
export function ciphertextBranch(context){const valid=validateHandoffContext(context);return 'codex/provider-packet-'+valid.runId+'-'+valid.attempt;}
async function boundedJson(response){
 if(!response.ok||!response.headers.get('content-type')?.includes('application/json'))fail();
 const reader=response.body?.getReader();if(!reader)fail();const chunks=[];let size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>256*1024)fail();chunks.push(value);}return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
 catch{try{await reader.cancel();}catch{}fail();}
}
export async function awaitCiphertextPacket({context,githubToken,fetcher=fetch,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),attempts=60}){
 if(typeof githubToken!=='string'||!githubToken||!Number.isInteger(attempts)||attempts<1||attempts>60)fail();
 const branch=ciphertextBranch(context);
 for(let attempt=0;attempt<attempts;attempt++){
  let response;try{response=await fetcher('https://api.github.com/repos/'+repository+'/contents/'+packetPath+'?'+new URLSearchParams({ref:branch}),{method:'GET',headers:{authorization:'Bearer '+githubToken,accept:'application/vnd.github+json','user-agent':'AdigunControl-Private-Handoff'},redirect:'error',signal:AbortSignal.timeout(15000)});}catch{fail();}
  if(response.status===404){try{await response.body?.cancel();}catch{}if(attempt+1<attempts){await sleep(10000);continue;}fail();}
  const file=await boundedJson(response);
  if(file?.type!=='file'||file.path!==packetPath||file.encoding!=='base64'||!Number.isInteger(file.size)||file.size<1||file.size>128*1024||typeof file.content!=='string'||file.content.length>180000)fail();
  const text=Buffer.from(file.content.replace(/\s/g,''),'base64');if(text.length!==file.size)fail();
  try{return JSON.parse(text.toString('utf8'));}catch{fail();}
 }
 fail();
}
function jobContext(){
 if(process.env.GITHUB_REF!=='refs/heads/main'||process.env.GITHUB_REPOSITORY!==repository||process.env.ADMIN_HANDOFF_CONFIRMATION!=='PREPARE PRIVATE PROVIDER PACKET'||!path.isAbsolute(process.env.RUNNER_TEMP||''))fail();
 return {sourceSha:process.env.GITHUB_SHA,runId:process.env.GITHUB_RUN_ID,attempt:process.env.GITHUB_RUN_ATTEMPT};
}
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 let privateKeyPath;
 try{
  const context=jobContext(),mode=process.argv[2];if(process.argv.length!==3||!['init','await'].includes(mode))fail();
  const privateDirectory=path.join(process.env.RUNNER_TEMP,'private-provider-handoff'),publicDirectory=path.join(process.env.RUNNER_TEMP,'public-provider-handoff');privateKeyPath=path.join(privateDirectory,'recipient-private.pem');
  if(mode==='init'){
   const keys=generateProviderHandoff(context);await fs.mkdir(privateDirectory,{mode:0o700});await fs.mkdir(publicDirectory,{mode:0o700});
   await fs.writeFile(privateKeyPath,keys.privateKey,{mode:0o600,flag:'wx'});await fs.writeFile(path.join(publicDirectory,'recipient.json'),JSON.stringify(keys.recipient),{mode:0o600,flag:'wx'});
   console.log(JSON.stringify({recipientPrepared:true,publicArtifactContainsOnlyPublicKeyAndContext:true,providerWrites:false,cloudStaged:false}));
  }else{
   try{
    const recipient=JSON.parse(await fs.readFile(path.join(publicDirectory,'recipient.json'),'utf8'));
    if(recipient.context.sourceSha!==context.sourceSha||recipient.context.runId!==context.runId||recipient.context.attempt!==context.attempt)fail();
    const packet=await awaitCiphertextPacket({context:recipient.context,githubToken:process.env.GITHUB_TOKEN});
    const bytes=openCanonicalMigration({packet,recipient,privateKeyPem:await fs.readFile(privateKeyPath,'utf8')});
    await fs.writeFile(path.join(privateDirectory,'canonical-migration.sql'),bytes,{mode:0o600,flag:'wx'});bytes.fill(0);
    console.log(JSON.stringify({prepared:true,encryptedHandoffAccepted:true,exactCanonicalHashVerified:true,plaintextPublished:false,providerWrites:false,databaseWrites:false,migrationApplied:false,functionDeployed:false,cloudStaged:false}));
   }finally{await fs.unlink(privateKeyPath).catch(()=>{});}
  }
 }catch{if(process.argv[2]==='await'&&privateKeyPath)await fs.unlink(privateKeyPath).catch(()=>{});console.error('PRIVATE_HANDOFF_NOT_PREPARED');process.exitCode=1;}
}
