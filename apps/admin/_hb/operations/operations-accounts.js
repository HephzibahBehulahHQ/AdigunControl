// Private UI only. Connector capabilities and every mutation are enforced again by the server.
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const PRODUCT=/^[a-z][a-z0-9-]{1,63}$/;
const actions={sign_out_session:{label:'Sign out this session',capability:'signOutSession',prefix:'SIGN OUT SESSION'},sign_out_all_sessions:{label:'Sign out all product sessions',capability:'signOutAllSessions',prefix:'SIGN OUT ALL SESSIONS'},pause_login_24h:{label:'Pause new sign-ins',capability:'pauseLogin',prefix:'PAUSE LOGIN'},allow_login:{label:'Restore new sign-ins',capability:'pauseLogin',prefix:'ALLOW LOGIN'}};
const element=(tag,text,className)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(className)e.className=className;return e;};
const button=(text,handler)=>{const e=element('button',text);e.type='button';e.addEventListener('click',handler);return e;};
const date=value=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString():'Not supplied';
export function accountActionConfirmation(action,email,product,sessionId){
 if(!Object.hasOwn(actions,action)||!PRODUCT.test(product||'')||typeof email!=='string'||!email.trim())throw Error('Invalid account action');
 if(product==='shared-auth'&&['pause_login_24h','allow_login'].includes(action))return actions[action].prefix+' '+email;
 if(action==='sign_out_session'&&!UUID.test(sessionId||''))throw Error('A specific session is required');
 return actions[action].prefix+' '+email+' ON '+product+(action==='sign_out_session'?' SESSION '+sessionId:'');
}
export function accountActionEffect(action,product){
 if(action==='sign_out_session')return 'Revoke the selected recorded session for this product. Other sessions and products are outside this action.';
 if(action==='sign_out_all_sessions')return 'Revoke recorded sessions for this account in this product. A fresh authorised sign-in can restore access.';
 if(action==='allow_login')return product==='shared-auth'?'Allow new sign-ins in the shared authentication project. This can affect more than one product.':'Allow new sign-ins for this product.';
 return product==='shared-auth'?'Pause new sign-ins for 24 hours in the shared authentication project. This can affect more than one product; existing access tokens or application cookies may remain usable.':'Pause new product sign-ins; this is separate from ending an existing session.';
}
export function sanitiseAccountConnector(value){
 if(!value||!PRODUCT.test(value.product||'')||typeof value.label!=='string'||!value.label.trim()||value.label.length>120)return null;
 const capabilities=Object.fromEntries(['listAccounts','listSessions','pauseLogin','signOutSession','signOutAllSessions'].map(key=>[key,value.capabilities?.[key]===true]));
 return {product:value.product,label:value.label,status:typeof value.status==='string'?value.status:'unavailable',scope:typeof value.scope==='string'?value.scope:null,capabilities,
  coverage:typeof value.coverage==='string'?value.coverage:typeof value.sessionCoverage==='string'?value.sessionCoverage:'Account/session coverage has not been supplied.',
  mutationAvailability:{allowed:value.mutationAvailability?.allowed===true,scope:value.mutationAvailability?.scope||'disabled'},readOnly:value.readOnly!==false};
}
export function createAccountsWorkspace({read,getSession,onFeedback=()=>{}}){
 let host=null,generation=0,initialised=false,connectors=[],selectedProduct='shared-auth',users=[],selectedAccount=null,sessions=[],usersStatus='not-checked',sessionsStatus='not-checked',sourceMessage='',sessionMessage='',auditMessage='',auditRows=[],page=1,nextPage=null,busy=false,search='',dialog=null,pending=null,submitting=false;
 const unconfirmed=new Map();
 const connector=()=>connectors.find(item=>item.product===selectedProduct);
 const permitted=()=>getSession().signedIn&&['Owner','Operator'].includes(getSession().role);
 const query=(resource='',extra={})=>'/api/admin/accounts'+resource+'?'+new URLSearchParams({product:selectedProduct,...extra});
 const current=stamp=>stamp===generation&&permitted();
 function mutationBlock(action,account){
  if(!permitted())return 'A verified account-operator session is required.';
  if([...unconfirmed.values()].some(item=>item.product===selectedProduct&&item.account.id===account.id))return 'An earlier account action has an unconfirmed outcome. Review its audit record before another action.';
  if(account.owner!==false)return account.owner?'The owner account is protected.':'Account protection state is unconfirmed.';
  const c=connector();if(!c?.capabilities[actions[action].capability])return 'This product has no verified connector for this action.';
  if(c.readOnly!==false||c.mutationAvailability.allowed!==true)return 'Account changes are disabled for this connection/environment. No change will be sent.';
  return '';
 }
 function actionControl(action,account,session){
  const control=button(actions[action].label,()=>openAction(action,account,session));const reason=mutationBlock(action,account);
  control.disabled=Boolean(reason)||submitting;control.title=reason||accountActionEffect(action,selectedProduct);control.className='account-action '+(action.startsWith('sign_out')?'account-signout':'');return control;
 }
 function clearSelection(){selectedAccount=null;sessions=[];sessionsStatus='not-checked';sessionMessage='';}
 async function loadConnectors(){
  const stamp=generation;
  try{const response=await read('/api/admin/accounts/connectors');if(!current(stamp))return;
   if(!Array.isArray(response.connectors))throw Error('Invalid connector registry');
   const records=response.connectors.map(sanitiseAccountConnector);if(records.some(x=>!x)||new Set(records.map(x=>x.product)).size!==records.length)throw Error('Invalid connector registry');connectors=records;
   if(!connector())selectedProduct=connectors.find(x=>x.capabilities.listAccounts)?.product||connectors[0]?.product||'shared-auth';
  }catch{if(!current(stamp))return;connectors=[{product:'shared-auth',label:'Shared authentication project (legacy)',status:'capabilities unavailable',scope:'shared-auth-project',capabilities:{listAccounts:true,listSessions:false,pauseLogin:false,signOutSession:false,signOutAllSessions:false},mutationAvailability:{allowed:false,scope:'disabled'},coverage:'Legacy registered-account feed only. Product connectors and session controls are unavailable.',readOnly:true}];}
  render();await loadUsers();
 }
 async function loadUsers(){
  const c=connector(),stamp=generation;users=[];nextPage=null;
  if(!c?.capabilities.listAccounts){usersStatus='unavailable';sourceMessage=c?.coverage||'No verified user connector is configured.';render();return;}
  usersStatus='loading';sourceMessage='';render();
  try{const response=await read(query('',{page}));if(!current(stamp))return;
   if(response.product!==undefined&&response.product!==selectedProduct||!Array.isArray(response.users))throw Error('Account source mismatch');
   users=response.users.filter(user=>UUID.test(user?.id||'')&&typeof user.email==='string'&&user.email.length<=254);
   if(users.length!==response.users.length)throw Error('Invalid account records');
   usersStatus='ready';nextPage=Number.isInteger(response.next_page)&&response.next_page>page?response.next_page:null;sourceMessage=response.coverage||c.coverage;
   if(selectedAccount){selectedAccount=users.find(user=>user.id===selectedAccount.id)||null;}
  }catch{if(!current(stamp))return;users=[];usersStatus='unavailable';sourceMessage='The selected account source is unavailable. No user count or login state can be inferred.';}
  render();
 }
 async function loadSessions(account){
  if(!permitted())return;selectedAccount=account;sessions=[];sessionMessage='';sessionsStatus='loading';render();const stamp=generation;
  if(!connector()?.capabilities.listSessions){sessionsStatus='unavailable';sessionMessage='Session listing is not connected for this product. Registered users do not establish active sessions.';render();return;}
  try{const response=await read(query('/sessions',{user_id:account.id}));if(!current(stamp)||selectedAccount?.id!==account.id)return;
   if(response.product!==selectedProduct||response.user_id!==account.id||!Array.isArray(response.sessions))throw Error('Session source mismatch');
   const valid=response.sessions.filter(session=>UUID.test(session?.id||'')&&session.user_id===account.id&&session.product===selectedProduct);
   if(valid.length!==response.sessions.length)throw Error('Invalid session membership');sessions=valid;sessionsStatus='ready';sessionMessage=response.coverage||'Recorded product sessions. These records are not a live-device heartbeat.';
  }catch{if(!current(stamp)||selectedAccount?.id!==account.id)return;sessions=[];sessionsStatus='unavailable';sessionMessage='Recorded sessions could not be verified. No active-session count can be inferred.';}
  render();
 }
 async function loadProductAudit(){
  const stamp=generation; auditRows=[];auditMessage='Loading product account audit…';render();
  try{const response=await read(query('/operations'));if(!current(stamp))return;
   if(!Array.isArray(response.operations))throw Error('Invalid audit source');
   auditRows=response.operations.filter(row=>row.product_id===selectedProduct);for(const row of auditRows){if(row.status==='succeeded')unconfirmed.delete(row.id);}auditMessage='Recorded account operations for this product/source.';
  }catch{if(!current(stamp))return;auditMessage='Account audit unavailable. An unconfirmed request must not be assumed successful.';}
  render();
 }
 function openAction(action,account,session){
  const blocked=mutationBlock(action,account);if(blocked){onFeedback(blocked);return;}
  if(submitting)return;if(action==='sign_out_session'&&!sessions.some(x=>x.id===session?.id&&x.user_id===account.id))return;
  pending={action,account:{...account},sessionId:session?.id,product:selectedProduct,requestId:crypto.randomUUID(),generation};
  if(dialog){dialog.close();dialog.remove();}dialog=element('dialog',undefined,'account-confirmation');dialog.setAttribute('aria-labelledby','account-action-title');
  const title=element('h2',actions[action].label);title.id='account-action-title';const form=element('form');
  form.append(title,element('p','Product: '+connector().label),element('p','Account: '+account.email));
  if(session)form.append(element('p','Session: '+session.id,'account-session-id'));
  form.append(element('p',accountActionEffect(action,selectedProduct)));
  if(selectedProduct==='shared-auth')form.append(element('p','Shared-project action: this is not limited to one independent product.','account-warning'));
  const expected=accountActionConfirmation(action,account.email,selectedProduct,session?.id);
  const instructions=element('p','Type '+expected);instructions.id='account-action-instructions';form.append(instructions);
  const confirmLabel=element('label','Exact confirmation');const input=element('input');input.autocomplete='off';input.required=true;input.setAttribute('aria-describedby',instructions.id);confirmLabel.append(input);
  const reasonLabel=element('label','Audit reason');const reason=element('textarea');reason.minLength=10;reason.maxLength=500;reason.required=true;reasonLabel.append(reason);
  const error=element('p');error.setAttribute('role','alert');const submit=element('button','Confirm '+actions[action].label.toLowerCase());submit.type='submit';
  const cancel=button('Cancel',()=>dialog.close());form.append(confirmLabel,reasonLabel,error,submit,cancel);dialog.append(form);document.body.append(dialog);
  dialog.addEventListener('cancel',e=>{if(submitting)e.preventDefault()});
  form.addEventListener('submit',async e=>{e.preventDefault();const item=pending;if(!item||submitting||item.product!==selectedProduct||item.generation!==generation||!permitted())return;
   if(input.value!==expected||reason.value.trim().length<10){error.textContent='Enter the exact product/account/session confirmation and a reason of 10 to 500 characters.';return;}
   submitting=true;submit.disabled=true;cancel.disabled=true;
   try{const payload={product:item.product,user_id:item.account.id,action:item.action,request_id:item.requestId,confirmation:input.value,reason:reason.value.trim()};if(item.sessionId)payload.session_id=item.sessionId;
    const response=await read(query(),{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});
    if(!current(item.generation))return;
    if(response.status!=='succeeded'||response.product!==undefined&&response.product!==item.product)throw Error('Unconfirmed operation');
    dialog.close();pending=null;onFeedback([response.message,response.revoked_sessions!==undefined?'Product sessions revoked: '+response.revoked_sessions:'',response.audit_warning,'Request '+item.requestId].filter(Boolean).join(' '));
    await loadUsers();if(item.action.startsWith('sign_out')&&current(item.generation))await loadSessions(item.account);
   }catch{if(!current(item.generation))return;unconfirmed.set(item.requestId,item);error.textContent='The outcome is unconfirmed for request '+item.requestId+'. Review the account action audit before another attempt. No automatic retry will run.';submit.hidden=true;}
   finally{if(current(item.generation)){submitting=false;cancel.disabled=false;render();}}
  });dialog.showModal();
 }
 function render(){
  if(!host?.isConnected)return;host.replaceChildren();if(!permitted()){host.append(element('p','A verified Owner or Operator session is required.'));return;}
  const controls=element('div',undefined,'account-controls');const label=element('label','Product / account source');const select=element('select');select.setAttribute('aria-label','Product account source');
  for(const item of connectors){const option=element('option',item.label+' — '+item.status);option.value=item.product;select.append(option);}select.value=selectedProduct;select.disabled=submitting||!connectors.length;
  select.addEventListener('change',()=>{generation++;selectedProduct=select.value;page=1;users=[];auditRows=[];auditMessage='';clearSelection();pending=null;if(dialog?.open)dialog.close();loadUsers()});label.append(select);controls.append(label,button('Refresh users',()=>{if(!submitting){generation++;clearSelection();loadUsers()}}));host.append(controls);
  const c=connector();host.append(element('p',c?.coverage||'Checking account-source connections…','account-coverage'));
  if(c){const caps=element('div',undefined,'account-capabilities');for(const [key,text]of [['listAccounts','Registered users'],['listSessions','Recorded sessions'],['signOutSession','Single-session sign-out'],['signOutAllSessions','All-product-sessions sign-out'],['pauseLogin','New sign-in policy']])caps.append(element('span',text+': '+(c.capabilities[key]?'Supported':'Not connected')));host.append(caps);if(c.product==='shared-auth')host.append(element('p','Shared authentication project: these are provider accounts, not the combined users of every product. Sign-in policy changes may affect multiple products.','account-warning'));if((c.readOnly!==false||c.mutationAvailability.allowed!==true))host.append(element('p','Changes are unavailable here. Buttons explain the missing connector or environment restriction; no action is sent.','account-warning'));}
  const status=element('p',usersStatus==='loading'?'Loading registered users…':sourceMessage);status.setAttribute('role','status');host.append(status);
  const searchLabel=element('label','Find a registered user');const searchInput=element('input');searchInput.type='search';searchInput.value=search;searchInput.addEventListener('input',()=>{search=searchInput.value;renderRows()});searchLabel.append(searchInput);host.append(searchLabel);
  const tableBox=element('div',undefined,'table-box account-table');const table=element('table');const head=element('thead'),heading=element('tr');for(const text of ['Account','Registered','Sign-in record','Actions']){const th=element('th',text);th.scope='col';heading.append(th)}head.append(heading);const body=element('tbody');table.append(head,body);tableBox.append(table);host.append(tableBox);
  function renderRows(){body.replaceChildren();const visible=users.filter(user=>(user.email+' '+user.id).toLowerCase().includes(search.toLowerCase()));
   for(const user of visible){const row=element('tr'),identity=element('td');identity.append(element('strong',user.email||user.id));if(user.owner)identity.append(element('small','Protected owner'));const controls=element('td',undefined,'account-row-actions');controls.append(button('View sessions',()=>loadSessions(user)),actionControl('sign_out_all_sessions',user));if(c?.capabilities.pauseLogin)controls.append(actionControl(Date.parse(user.banned_until)>Date.now()?'allow_login':'pause_login_24h',user));
    const signIn=selectedProduct==='shared-auth'?'Provider: '+date(user.last_sign_in_at):'Product verification: '+date(user.last_product_sign_in_at||user.last_verified_at);
    row.append(identity,element('td',date(user.created_at)),element('td',signIn),controls);body.append(row);
   }
   if(!visible.length){const cell=element('td',usersStatus==='ready'?(users.length?'No matching user on this page.':'No registered users returned for this source/page.'):'Users unavailable or not checked; no count inferred.');cell.colSpan=4;const row=element('tr');row.append(cell);body.append(row);}
  }renderRows();
  const paging=element('div',undefined,'account-controls');if(page>1)paging.append(button('Previous users',()=>{page--;clearSelection();loadUsers()}));if(nextPage)paging.append(button('Next users',()=>{page=nextPage;clearSelection();loadUsers()}));host.append(paging);
  if(selectedAccount){const panel=element('section',undefined,'account-session-panel');panel.setAttribute('aria-label','Selected account sessions');panel.append(element('h2','Sessions · '+selectedAccount.email),element('p','Product: '+(c?.label||selectedProduct)),element('p',sessionMessage||'Checking recorded product sessions…'));panel.append(actionControl('sign_out_all_sessions',selectedAccount));
   for(const session of sessions){const row=element('article',undefined,'account-session-row');row.append(element('h3','Session '+session.id.slice(0,8)),element('p',session.id,'account-session-id'),element('p','Recorded: '+date(session.created_at)+' · Refreshed: '+date(session.refreshed_at)+' · Expires: '+date(session.expires_at)),element('p','Recorded session — current device activity is not established.'),actionControl('sign_out_session',selectedAccount,session));panel.append(row);}
   if(sessionsStatus==='ready'&&!sessions.length)panel.append(element('p','No recorded product sessions returned. This is not a statement about offline/local workspaces.'));host.append(panel);
  }
  const audit=element('section',undefined,'account-session-panel');audit.append(element('h2','Account action audit'),button('Review product account audit',loadProductAudit),element('p',auditMessage||'Refresh on demand to check recorded outcomes.'));
  for(const record of auditRows){audit.append(element('p',[date(record.created_at),record.action,record.status,'Request '+record.id,record.target_user_id,record.target_session_id].filter(Boolean).join(' · ')));}host.append(audit);

 }
 return {mount(target){host=target;if(!initialised&&permitted()){initialised=true;queueMicrotask(loadConnectors)}render();},refresh(){if(!initialised){initialised=true;return loadConnectors()}generation++;clearSelection();return loadUsers();},reset(){generation++;initialised=false;connectors=[];selectedProduct='shared-auth';users=[];usersStatus='not-checked';sourceMessage='';auditRows=[];auditMessage='';search='';page=1;nextPage=null;unconfirmed.clear();clearSelection();pending=null;submitting=false;if(dialog?.open)dialog.close();dialog?.remove();dialog=null;host?.replaceChildren();host=null;}};
}
