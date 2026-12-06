import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync(new URL('../cyber-os/catalog-loader.js',import.meta.url),'utf8');
test('leaving Cyber OS aborts its pending catalogue read and prevents subsequent reads/events',async()=>{
 let exit,calls=0,events=0;
 const window={addEventListener:(name,fn)=>{assert.equal(name,'pagehide');exit=fn;}};
 vm.runInNewContext(source,{window,AbortController,CustomEvent:class{},document:{dispatchEvent:()=>events++},fetch:async(url,{signal})=>{
  calls++;return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('Page left')),{once:true}));
 }});
 exit();await window.CYBER_CATALOGS_READY;assert.equal(calls,1);assert.equal(events,0);
});
test('an active Cyber OS page retains all six source loads and the completion event',async()=>{
 let calls=0,events=0;const window={addEventListener(){}};
 vm.runInNewContext(source,{window,AbortController,CustomEvent:class{},document:{dispatchEvent:()=>events++},fetch:async()=>{
  calls++;return{ok:true,json:async()=>({records:[{name:'Source-backed fixture',summary:'Reference',sourceUrl:'https://example.test/'}]})};
 }});
 await window.CYBER_CATALOGS_READY;assert.equal(calls,6);assert.equal(events,1);assert.equal(window.CYBER_HUB.externalRecords.length,6);
});
