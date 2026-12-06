// Encryption-only transport. This module has no provider client or SQL executor.
import {generateKeyPairSync,createPublicKey,createPrivateKey,createHash,randomBytes,publicEncrypt,privateDecrypt,createCipheriv,createDecipheriv,constants} from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
export const CANONICAL_MIGRATION_SHA256='93b76a84b090ccc659f90ed5b5bde4ed600ba999a6544ccde70b605a338490ca';
export const HANDOFF_PADDED_BYTES=65536;
const purpose='admin-provider-private-migration-v1',hex=/^[a-f0-9]{64}$/;
const fail=()=>{throw Error('PRIVATE_HANDOFF_REJECTED');};
const hash=value=>createHash('sha256').update(value).digest('hex');
const fingerprint=key=>hash(key.export({type:'spki',format:'der'}));
function publicKey(pem){
 if(typeof pem!=='string'||pem.length>2048||!pem.startsWith('-----BEGIN PUBLIC KEY-----'))fail();
 let key;try{key=createPublicKey(pem);}catch{fail();}if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength!==3072)fail();return key;
}
export function validateHandoffContext(context){
 const names=['purpose','sourceSha','runId','attempt','nonce','keyFingerprint','expectedSha256'];
 if(!context||Object.keys(context).sort().join(',')!==names.sort().join(',')||context.purpose!==purpose||!/^[a-f0-9]{40}$/.test(context.sourceSha||'')||!/^\d{1,20}$/.test(context.runId||'')||!/^\d{1,5}$/.test(context.attempt||'')||!hex.test(context.nonce||'')||!hex.test(context.keyFingerprint||'')||!hex.test(context.expectedSha256||''))fail();
 return Object.fromEntries(names.sort().map(name=>[name,context[name]]));
}
export function generateProviderHandoff({sourceSha,runId,attempt,expectedSha256=CANONICAL_MIGRATION_SHA256}){
 const preliminary=validateHandoffContext({purpose,sourceSha,runId,attempt,nonce:randomBytes(32).toString('hex'),keyFingerprint:'0'.repeat(64),expectedSha256});
 const pair=generateKeyPairSync('rsa',{modulusLength:3072});
 const context={...preliminary,keyFingerprint:fingerprint(pair.publicKey)};
 return {recipient:{context,publicKey:pair.publicKey.export({type:'spki',format:'pem'})},privateKey:pair.privateKey.export({type:'pkcs8',format:'pem'})};
}
function decode(value,bytes){if(typeof value!=='string'||value.length!==Math.ceil(bytes/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))fail();const data=Buffer.from(value,'base64');if(data.length!==bytes||data.toString('base64')!==value)fail();return data;}
export function sealHandoffBytes({bytes,recipient}){
 try{
  const context=validateHandoffContext(recipient?.context),key=publicKey(recipient?.publicKey);
  if(fingerprint(key)!==context.keyFingerprint||!Buffer.isBuffer(bytes)||bytes.length<1||bytes.length>HANDOFF_PADDED_BYTES-4||hash(bytes)!==context.expectedSha256)fail();
  const padded=randomBytes(HANDOFF_PADDED_BYTES);padded.writeUInt32BE(bytes.length,0);bytes.copy(padded,4);
  const symmetric=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',symmetric,iv);cipher.setAAD(Buffer.from(JSON.stringify(context)));
  const ciphertext=Buffer.concat([cipher.update(padded),cipher.final()]);
  const wrapped=publicEncrypt({key,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},symmetric);symmetric.fill(0);padded.fill(0);
  return {version:1,algorithm:'RSA-OAEP-SHA256+AES-256-GCM',context,wrappedKey:wrapped.toString('base64'),iv:iv.toString('base64'),tag:cipher.getAuthTag().toString('base64'),ciphertext:ciphertext.toString('base64')};
 }catch{fail();}
}
export function openHandoffBytes({packet,recipient,privateKeyPem}){
 try{
  const context=validateHandoffContext(recipient?.context),received=validateHandoffContext(packet?.context);
  if(packet?.version!==1||packet.algorithm!=='RSA-OAEP-SHA256+AES-256-GCM'||Object.keys(packet).sort().join(',')!==['algorithm','ciphertext','context','iv','tag','version','wrappedKey'].sort().join(',')||JSON.stringify(context)!==JSON.stringify(received))fail();
  const key=createPrivateKey(privateKeyPem);if(key.asymmetricKeyType!=='rsa'||key.asymmetricKeyDetails.modulusLength!==3072||fingerprint(createPublicKey(key))!==context.keyFingerprint||fingerprint(publicKey(recipient.publicKey))!==context.keyFingerprint)fail();
  const symmetric=privateDecrypt({key,oaepHash:'sha256',padding:constants.RSA_PKCS1_OAEP_PADDING},decode(packet.wrappedKey,384));
  const decipher=createDecipheriv('aes-256-gcm',symmetric,decode(packet.iv,12));decipher.setAAD(Buffer.from(JSON.stringify(context)));decipher.setAuthTag(decode(packet.tag,16));
  const padded=Buffer.concat([decipher.update(decode(packet.ciphertext,HANDOFF_PADDED_BYTES)),decipher.final()]);symmetric.fill(0);
  const size=padded.readUInt32BE(0);if(size<1||size>HANDOFF_PADDED_BYTES-4)fail();const bytes=Buffer.from(padded.subarray(4,4+size));padded.fill(0);if(hash(bytes)!==context.expectedSha256)fail();return bytes;
 }catch{fail();}
}
export function sealCanonicalMigration({bytes,recipient}){
 if(recipient?.context?.expectedSha256!==CANONICAL_MIGRATION_SHA256)fail();return sealHandoffBytes({bytes,recipient});
}
export function openCanonicalMigration(options){
 if(options.recipient?.context?.expectedSha256!==CANONICAL_MIGRATION_SHA256)fail();return openHandoffBytes(options);
}
// Root uses this local command with the actual private canonical file; only ciphertext is written.
if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
 try{
  const [mode,source,recipientPath,destination,...extra]=process.argv.slice(2);if(mode!=='seal'||!source||!recipientPath||!destination||extra.length)fail();
  const bytes=await fs.readFile(source),recipient=JSON.parse(await fs.readFile(recipientPath,'utf8'));
  const packet=sealCanonicalMigration({bytes,recipient});await fs.writeFile(destination,JSON.stringify(packet),{mode:0o600,flag:'wx'});
  console.log(JSON.stringify({encrypted:true,canonicalHashVerified:true,plaintextPublished:false,providerWrites:false}));
 }catch{console.error('PRIVATE_HANDOFF_REJECTED');process.exitCode=1;}
}
