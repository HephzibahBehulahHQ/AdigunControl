import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source=fs.readFileSync(new URL('../apps/terminal/adigun-admin.js',import.meta.url),'utf8');
async function status(response){
 let init;const ids=['accessStatus','identityEmail','heroAuth','heroIdentity','systemState','identityState','identityDetail','overviewAccessState','overviewAccessDot','overviewClearance','overviewIdentity','overviewIdentityStatus','overviewIdentityDetail','overviewSessionStatus','overviewSessionDetail','overviewEdgeState','overviewLastSeen','overviewEventTime','overviewEventTitle','overviewEventText','overviewHeartbeat'];
 const fields=Object.fromEntries(ids.map(id=>['#'+id,{textContent:'',className:'',style:{},classList:{add(){},remove(){}}}]));
 vm.runInNewContext(source,{document:{documentElement:{dataset:{hbAdminShell:'true'}},hidden:false,querySelector:id=>fields[id]||null,querySelectorAll:()=>[],addEventListener:(name,fn)=>{if(name==='DOMContentLoaded')init=fn;}},setInterval(){},AbortSignal,console,fetch:async(path,options)=>{assert.equal(path,'/api/admin/security/session');assert.equal(options.redirect,'error');return response;}});
 init();await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));return fields;
}
test('Command Room marks a failing status service unknown rather than inventing an Access denial',async()=>{
 const fields=await status(Response.json({error:'upstream unavailable'},{status:503}));
 assert.equal(fields['#overviewClearance'].textContent,'UNKNOWN');assert.equal(fields['#overviewEventTitle'].textContent,'ACCESS STATUS UNAVAILABLE');
});
test('Command Room reports the verified session and timestamps the successful check rather than a local heartbeat',async()=>{
 const fields=await status(Response.json({session:{email:'owner@example.test',role:'Owner'}}));
 assert.equal(fields['#overviewIdentity'].textContent,'owner@example.test');assert.equal(fields['#overviewClearance'].textContent,'APPROVED');assert.match(fields['#overviewHeartbeat'].textContent,/^LAST VERIFIED/);
});
