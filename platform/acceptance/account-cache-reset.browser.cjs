// Local synthetic acceptance only. Requires Playwright and a Chromium installation.
// No production host, account credentials or provider requests are used.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');
const source = process.env.ADMIN_ACCEPTANCE_SOURCE || path.resolve(__dirname, '../../apps/admin/_hb/operations/operations-accounts.js');
const first = {id:'11111111-1111-4111-8111-111111111111', email:'first@example.test', owner:false};
const second = {id:'22222222-2222-4222-8222-222222222222', email:'second@example.test', owner:false};
const auditId = '33333333-3333-4333-8333-333333333333';
const product = 'adigun-simulator';
(async () => {
  const browser = await chromium.launch({executablePath:process.env.ADMIN_TEST_CHROMIUM || '/usr/bin/chromium', headless:true});
  try {
    const page = await browser.newPage();
    let phase = 1, completeOldAction, actionSeen;
    const seen = new Promise(resolve => { actionSeen = resolve; });
    const oldAction = new Promise(resolve => { completeOldAction = resolve; });
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      assert.equal(url.origin, 'http://127.0.0.1:4290', 'No external requests permitted');
      if (url.pathname === '/') return route.fulfill({contentType:'text/html', body:`<main id="test"></main><script type="module">
        import {createAccountsWorkspace} from '/accounts.js';
        window.feedback=[];
        window.workspace=createAccountsWorkspace({read:async(p,o)=>{const r=await fetch(p,o);if(!r.ok)throw Error();const data=await r.json();window.lastCompletedMethod=o?.method||'GET';return data},getSession:()=>({signedIn:true,role:'Owner'}),onFeedback:m=>window.feedback.push(m)});
        window.workspace.mount(document.getElementById('test'));
      </script>`});
      if (url.pathname === '/accounts.js') return route.fulfill({contentType:'text/javascript',body:fs.readFileSync(source,'utf8')});
      let body;
      if (route.request().method() === 'POST') {
        actionSeen(); await oldAction;
        body = {product,status:'succeeded',revoked_sessions:1};
      } else if (url.pathname.endsWith('/connectors')) {
        body = {connectors:[{product,label:'Simulator',status:'verified',readOnly:false,capabilities:{listAccounts:true,signOutAllSessions:true},mutationAvailability:{allowed:true}}]};
      } else if (url.pathname.endsWith('/operations')) {
        body = {product,operations:phase===1?[{product_id:product,id:auditId,action:'sign_out_all_sessions',status:'succeeded',target_user_id:first.id}]:[]};
      } else body = {product,users:[phase===1?first:second]};
      return route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
    });
    await page.goto('http://127.0.0.1:4290/');
    await page.getByText(first.email,{exact:true}).waitFor();
    await page.getByLabel('Find a registered user').fill(first.email);
    await page.getByRole('button',{name:'Review product account audit',exact:true}).click();
    await page.getByText('Request '+auditId,{exact:false}).waitFor();
    await page.getByRole('button',{name:'Sign out all product sessions',exact:true}).click();
    await page.getByLabel('Exact confirmation').fill('SIGN OUT ALL SESSIONS '+first.email+' ON '+product);
    await page.getByLabel('Audit reason').fill('Synthetic cache isolation acceptance');
    await page.getByRole('button',{name:'Confirm sign out all product sessions',exact:true}).click();
    await seen;
    phase = 2;
    await page.evaluate(() => {window.workspace.reset(); window.workspace.mount(document.getElementById('test'));});
    assert.equal(await page.getByLabel('Find a registered user').inputValue(),'');
    await page.getByText(second.email,{exact:true}).waitFor();
    assert.equal(await page.getByText('Request '+auditId,{exact:false}).count(),0);
    assert.equal(await page.getByText(first.email,{exact:false}).count(),0);
    await page.getByRole('button',{name:'Sign out all product sessions',exact:true}).click();
    await page.getByRole('dialog').waitFor();
    const completed = page.waitForResponse(response => response.request().method()==='POST');
    completeOldAction(); await completed;
    await page.waitForFunction(() => window.lastCompletedMethod==='POST');
    assert.equal(await page.getByRole('dialog').isVisible(),true);
    assert.match(await page.getByRole('dialog').innerText(),/second@example\.test/);
    assert.deepEqual(await page.evaluate(() => window.feedback),[]);
    console.log('PASS: reset clears private search/audit and late old action cannot close the next session dialog or disclose its result.');
  } finally { await browser.close(); }
})().catch(error => {console.error(error);process.exitCode=1;});
