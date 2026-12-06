import assert from 'node:assert/strict';
import test from 'node:test';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {CANONICAL_MIGRATION_SHA256,HANDOFF_PADDED_BYTES,generateProviderHandoff,sealHandoffBytes,openHandoffBytes,sealCanonicalMigration,openCanonicalMigration} from './admin-provider-private-handoff.mjs';
const content=Buffer.from('synthetic private transport fixture; no real source SQL');
const fixture=generateProviderHandoff({sourceSha:'a'.repeat(40),runId:'1234',attempt:'1',expectedSha256:createHash('sha256').update(content).digest('hex')});
test('one-job encrypted handoff preserves exact bytes and exposes only padded ciphertext/context',()=>{
 const packet=sealHandoffBytes({bytes:content,recipient:fixture.recipient});assert.deepEqual(openHandoffBytes({packet,recipient:fixture.recipient,privateKeyPem:fixture.privateKey}),content);
 assert.equal(Buffer.from(packet.ciphertext,'base64').length,HANDOFF_PADDED_BYTES);assert.doesNotMatch(JSON.stringify(packet),/synthetic private transport fixture|BEGIN PRIVATE KEY/);
 assert.notEqual(sealHandoffBytes({bytes:content,recipient:fixture.recipient}).ciphertext,packet.ciphertext);
});
test('wrong run/source/attempt/nonce/context rejects replay and altered payload rejects authentication',()=>{
 const packet=sealHandoffBytes({bytes:content,recipient:fixture.recipient});
 for(const field of ['sourceSha','runId','attempt','nonce']){const recipient=structuredClone(fixture.recipient);recipient.context[field]=field==='sourceSha'?'b'.repeat(40):field==='nonce'?'b'.repeat(64):'2';assert.throws(()=>openHandoffBytes({packet,recipient,privateKeyPem:fixture.privateKey}),/PRIVATE_HANDOFF_REJECTED/);}
 for(const field of ['tag','ciphertext','wrappedKey','iv']){const changed=structuredClone(packet);changed[field]=(changed[field][0]==='A'?'B':'A')+changed[field].slice(1);assert.throws(()=>openHandoffBytes({packet:changed,recipient:fixture.recipient,privateKeyPem:fixture.privateKey}),/PRIVATE_HANDOFF_REJECTED/);}
});
test('canonical controller cannot accept a fixture hash or arbitrary content',()=>{
 assert.throws(()=>sealCanonicalMigration({bytes:content,recipient:fixture.recipient}),/PRIVATE_HANDOFF_REJECTED/);
 const real=generateProviderHandoff({sourceSha:'a'.repeat(40),runId:'1234',attempt:'1'});assert.equal(real.recipient.context.expectedSha256,CANONICAL_MIGRATION_SHA256);
 assert.throws(()=>sealCanonicalMigration({bytes:content,recipient:real.recipient}),/PRIVATE_HANDOFF_REJECTED/);
 assert.throws(()=>openCanonicalMigration({packet:sealHandoffBytes({bytes:content,recipient:fixture.recipient}),recipient:fixture.recipient,privateKeyPem:fixture.privateKey}),/PRIVATE_HANDOFF_REJECTED/);
});
test('malformed context, wrong key and oversized plaintext fail without printing data',()=>{
 for(const patch of [{sourceSha:'main'},{runId:'../bad'},{attempt:'x'},{expectedSha256:'not-a-hash'}])assert.throws(()=>generateProviderHandoff({sourceSha:'a'.repeat(40),runId:'1234',attempt:'1',...patch}),/PRIVATE_HANDOFF_REJECTED/);
 const packet=sealHandoffBytes({bytes:content,recipient:fixture.recipient});assert.throws(()=>openHandoffBytes({packet,recipient:fixture.recipient,privateKeyPem:'private malformed key'}),/PRIVATE_HANDOFF_REJECTED/);
 assert.throws(()=>sealHandoffBytes({bytes:Buffer.alloc(HANDOFF_PADDED_BYTES),recipient:fixture.recipient}),/PRIVATE_HANDOFF_REJECTED/);
});
test('transport module contains no provider client, canonical SQL body or deployment executor',async()=>{
 const source=await readFile(new URL('./admin-provider-private-handoff.mjs',import.meta.url),'utf8');assert.doesNotMatch(source,/api\.supabase\.com|read_only:false|spawn\(|execFile\(|create function public\./);assert.match(source,/mode:0o600,flag:'wx'/);
});
