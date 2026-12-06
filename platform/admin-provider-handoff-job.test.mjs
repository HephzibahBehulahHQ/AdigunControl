import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {generateProviderHandoff} from './admin-provider-private-handoff.mjs';
import {awaitCiphertextPacket,ciphertextBranch} from './admin-provider-handoff-job.mjs';
const context=generateProviderHandoff({sourceSha:'a'.repeat(40),runId:'1234',attempt:'2',expectedSha256:createHash('sha256').update('fixture').digest('hex')}).recipient.context;
const hidden='PRIVATE_GITHUB_TOKEN_NOT_TO_BE_PRINTED';
test('recipient polls GET only its exact job-owned ciphertext branch and accepts no plaintext path',async()=>{
 let calls=0,sleeps=0;const packet={version:1,ciphertext:'test fixture, never SQL'};const text=Buffer.from(JSON.stringify(packet));
 const result=await awaitCiphertextPacket({context,githubToken:hidden,attempts:2,sleep:async()=>{sleeps++;},fetcher:async(input,init)=>{
  calls++;const url=new URL(input);assert.equal(init.method,'GET');assert.equal(init.redirect,'error');assert.equal(init.headers.authorization,'Bearer '+hidden);assert.equal(url.hostname,'api.github.com');assert.equal(url.pathname,'/repos/HephzibahBehulahHQ/AdigunControl/contents/handoff/provider-packet.json');assert.equal(url.searchParams.get('ref'),ciphertextBranch(context));
  return calls===1?new Response(null,{status:404}):Response.json({type:'file',path:'handoff/provider-packet.json',encoding:'base64',size:text.length,content:text.toString('base64')});
 }});assert.deepEqual(result,packet);assert.equal(calls,2);assert.equal(sleeps,1);
});
test('denied, wrong paths, oversized and unavailable ciphertext stop with bounded error',async()=>{
 for(const body of [()=>new Response(hidden,{status:403}),()=>Response.json({type:'file',path:'private.sql',encoding:'base64',size:1,content:'eA=='}),()=>Response.json({type:'file',path:'handoff/provider-packet.json',encoding:'base64',size:200000,content:'eA=='}),()=>new Response(null,{status:404})]){
  await assert.rejects(awaitCiphertextPacket({context,githubToken:hidden,attempts:1,fetcher:async()=>body()}),error=>error.message==='PRIVATE_HANDOFF_NOT_PREPARED'&&!error.message.includes(hidden));
 }
 let called=false;await assert.rejects(awaitCiphertextPacket({context,githubToken:'',fetcher:async()=>{called=true;}}));assert.equal(called,false);
});
test('installer publishes only its public recipient and isolates provider credentials from transport',async()=>{
 const source=await readFile(new URL('./admin-provider-handoff-job.mjs',import.meta.url),'utf8'),workflow=await readFile(new URL('../.github/workflows/admin-provider-install.yml',import.meta.url),'utf8');
 assert.doesNotMatch(source,/api\.supabase\.com|read_only:false|spawn\(|execFile\(/);assert.match(source,/openCanonicalMigration/);assert.match(source,/fs\.unlink\(privateKeyPath\)/);assert.match(source,/mode:0o600,flag:'wx'/);
 const artifact=workflow.slice(workflow.indexOf('- name: Publish only public recipient'),workflow.indexOf('- name: Install exact reviewed'));
 const receive=workflow.slice(workflow.indexOf('- name: Receive exact private packet'),workflow.indexOf('- name: Apply exact scoped adapter'));
 assert.match(artifact,/upload-artifact@v4/);assert.match(artifact,/public-provider-handoff\/recipient.json/);assert.doesNotMatch(artifact,/secrets\.|SUPABASE|private-provider-handoff\/|canonical-migration.sql/);
 assert.match(receive,/admin-provider-handoff-job.mjs await/);assert.doesNotMatch(receive,/secrets\.|SUPABASE/);assert.match(workflow,/contents: read/);
});
