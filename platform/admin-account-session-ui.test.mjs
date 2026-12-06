import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../apps/admin/_hb/operations/operations-accounts.js',import.meta.url),'utf8');
const ui=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
test('single-session confirmation includes exact independent product and full session',()=>{
 const id='22222222-2222-4222-8222-222222222222';
 assert.equal(ui.accountActionConfirmation('sign_out_session','synthetic@example.test','adigun-simulator',id),'SIGN OUT SESSION synthetic@example.test ON adigun-simulator SESSION '+id);
 assert.throws(()=>ui.accountActionConfirmation('sign_out_session','synthetic@example.test','adigun-simulator'));
 assert.throws(()=>ui.accountActionConfirmation('sign_out_all_sessions','synthetic@example.test','../other'));
});
test('unknown connector flags fail closed and malformed product keys are rejected',()=>{
 const value=ui.sanitiseAccountConnector({product:'adigun-simulator',label:'Simulator',capabilities:{signOutSession:'true'},mutationAvailability:{allowed:'true'}});
 assert.equal(value.readOnly,true);assert.equal(value.capabilities.signOutSession,false);assert.equal(value.mutationAvailability.allowed,false);
 assert.equal(ui.sanitiseAccountConnector({product:'https://other.invalid',label:'Injected'}),null);
});
test('shared login policy explicitly warns about cross-product scope and token lifetime',()=>{
 assert.match(ui.accountActionEffect('pause_login_24h','shared-auth'),/more than one product/);
 assert.match(ui.accountActionEffect('pause_login_24h','shared-auth'),/remain usable/);
 assert.match(ui.accountActionEffect('sign_out_all_sessions','adigun-simulator'),/this product/);
});
