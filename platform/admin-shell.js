import {requireSession} from '/_hb/operations/operations-model.js';
/* Private presentation shell. Authorization remains enforced by the Worker. */
const root = document.documentElement;
if (root.dataset.hbAdminShell === 'true') mount();
function make(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}
function link(text, href, className) { const node = make('a', text, className); node.href = href; return node; }
function button(text, label) { const node = make('button', text); node.type = 'button'; if (label) { node.title = label; node.setAttribute('aria-label', label); } return node; }
function mount() {
  if (document.getElementById('hb-admin-header')) return;
  document.body.classList.add('hb-admin-redesign');
  const operations = Boolean(document.getElementById('detail-view'));
  const sidebar = document.querySelector(operations ? '.sidebar' : '.os-sidebar');
  const oldHeader = document.querySelector(operations ? '.topbar' : '.os-top');
  if (!sidebar || !oldHeader) return;
  const brands = [['⚡', 'Elektroniker'], ['📈', 'Trading'], ['🤖', 'AI'], ['✝️', 'Evangelist'], ['🏛️', 'Politics']];
  const destinations = [
    ['Overview', '/#overview'], ['Assets & reconnaissance', '/#assets'], ['Products', '/#products'],
    ['Users & access', '/#users'], ['Releases', '/#releases'], ['Protection & cases', '/#incidents'],
    ['Security events', '/#siem'], ['Content & catalogue', '/#content'], ['Audit log', '/#audit'], ['Connections', '/#connections']
  ];
  const header = make('header', undefined, 'hb-admin-top'); header.id = 'hb-admin-header';
  const toggle = button('☰', 'Open navigation'); toggle.className = 'hb-admin-menu'; toggle.setAttribute('aria-expanded', 'false');
  sidebar.id = 'hb-admin-navigation'; toggle.setAttribute('aria-controls', sidebar.id);
  const identity = link('', '/', 'hb-admin-identity'); const mark = make('img'); mark.src = '/_hb/admin-cinema/hb-mark.png'; mark.alt = ''; mark.width = 44; mark.height = 30; identity.append(mark, make('span', 'HEPHZIBAH BEHULAH'));
  const scope = make('nav', undefined, 'hb-admin-brands'); scope.setAttribute('aria-label', 'Brand scope'); scope.setAttribute('translate', 'no');
  let brand = 'all';
  try { brand = new URLSearchParams(location.search).get('brand') || sessionStorage.getItem('hb-admin-brand') || 'all'; } catch {}
  if (!brands.some(([, name]) => name === brand)) brand = 'all';
  function selectBrand(value, notify = true) {
    brand = value;
    for (const control of scope.children) control.setAttribute('aria-pressed', String(control.dataset.brand === brand));
    try { sessionStorage.setItem('hb-admin-brand', brand); } catch {}
    if (notify) window.dispatchEvent(new CustomEvent('hb-admin-brand', {detail: {brand}}));
  }
  for (const [icon, name] of brands) {
    const control = button('', icon + ' ' + name); control.dataset.brand = name;
    const symbol = make('span', icon); symbol.setAttribute('aria-hidden', 'true'); control.append(symbol, make('span', name, 'hb-admin-brand-name'));
    control.onclick = () => {
      const next = brand === name ? 'all' : name;
      if (!operations) { location.assign('/' + (next === 'all' ? '' : '?brand=' + encodeURIComponent(next)) + '#products'); return; }
      selectBrand(next);
    };
    scope.append(control);
  }
  selectBrand(brand, false);
  const utilities = make('div', undefined, 'hb-admin-utilities');
  const theme = make('select'); theme.setAttribute('aria-label', 'Colour theme');
  for (const [value, label] of [['system', '◐ System'], ['dark', '☾ Dark'], ['light', '☀ Light']]) { const option = make('option', label); option.value = value; theme.append(option); }
  const media = matchMedia('(prefers-color-scheme: dark)'); let preference = 'system';
  try { preference = localStorage.getItem('hb-colour-theme') || 'system'; } catch {}
  if (!['system', 'dark', 'light'].includes(preference)) preference = 'system';
  function applyTheme() {
    const value = preference === 'system' ? media.matches ? 'dark' : 'light' : preference;
    root.dataset.hbTheme = value; root.dataset.theme = value; root.dataset.hbThemePreference = preference;
    root.style.colorScheme = value; document.body.classList.toggle('light', value === 'light'); theme.value = preference;
    document.dispatchEvent(new CustomEvent('hb:theme', {detail: {theme: value, preference}}));
  }
  theme.onchange = () => { preference = theme.value; try { localStorage.setItem('hb-colour-theme', preference); } catch {} applyTheme(); };
  media.addEventListener('change', () => { if (preference === 'system') applyTheme(); }); applyTheme();
  const account = make('details', undefined, 'hb-admin-account'); const accountLabel = make('summary', '○ Account');
  const accountPanel = make('div'); const sessionState = make('p', 'Verifying private session…'); sessionState.setAttribute('role', 'status');
  accountPanel.append(sessionState, link('Sign out', '/cdn-cgi/access/logout')); account.append(accountLabel, accountPanel);
  const env = oldHeader.querySelector('#environment'); if (env) utilities.append(env);
  utilities.append(theme, account); header.append(toggle, identity, scope, utilities);
  function placeLanguage() { const control = document.getElementById('hbLanguageControl'); if (control && control.parentElement !== utilities) utilities.prepend(control); }
  new MutationObserver(placeLanguage).observe(document.body, {childList: true}); placeLanguage();
  if (![...document.scripts].some(script => /language-system\.js(?:\?|$)/.test(script.src))) { const script = make('script'); script.src = '/_hb/language-system.js'; script.defer = true; document.head.append(script); }

  // Preserve operational status/search IDs and their existing event handlers.
  const controls = make('div', undefined, 'hb-admin-local-controls');
  const searchInput = oldHeader.querySelector('#globalResourceSearch, .cyber-top-search, #globalSearch'); const search = searchInput?.closest('.hb-search-wrap, .cyber-top-search') || searchInput; if (search) controls.append(search);
  for (const selector of ['#role', '#access', '#accessStatus', '#identityEmail']) { const node = document.querySelector(selector); if (node) accountPanel.prepend(node); }
  oldHeader.replaceWith(controls); document.body.prepend(header);
  const measureHeader = () => root.style.setProperty('--hb-top-height', Math.ceil(header.getBoundingClientRect().height) + 'px');
  new ResizeObserver(measureHeader).observe(header); measureHeader();
  sidebar.querySelector('.brand, .os-brand')?.remove();
  if (operations) sidebar.replaceChildren();
  const global = make('nav', undefined, 'hb-admin-global-nav'); global.setAttribute('aria-label', 'Admin operations');
  global.append(make('small', 'OPERATIONS'));
  for (const [label, href] of destinations) global.append(link(label, href));
  const workspaceNav = make('nav', undefined, 'hb-admin-global-nav hb-admin-workspaces'); workspaceNav.setAttribute('aria-label', 'Admin workspaces');
  workspaceNav.append(make('small', 'WORKSPACES'));
  for (const [label, href] of [['Command Room', '/admin/'], ['Tool Lab', '/admin/tools/'], ['Cyber OS', '/admin/cyber-os/']]) workspaceNav.append(link(label, href));
  sidebar.prepend(global, workspaceNav);
  for (const node of sidebar.querySelectorAll('a[href]')) {
    const href = node.getAttribute('href'); if (href?.startsWith('#')) node.href = location.pathname + location.search + href;
  }
  sidebar.querySelectorAll('details[data-nav-group="external"], .os-status').forEach(node => node.remove());
  const backdrop = button('', 'Close navigation'); backdrop.className = 'hb-admin-nav-backdrop'; backdrop.hidden = true;
  document.body.append(backdrop);
  const mobile = matchMedia('(max-width: 800px)');
  const syncNavAccess = () => { sidebar.inert = mobile.matches && !document.body.classList.contains('hb-admin-nav-open'); };
  mobile.addEventListener('change', () => { closeNav(); syncNavAccess(); }); syncNavAccess();
  function closeNav(focus = false) { document.body.classList.remove('hb-admin-nav-open'); toggle.setAttribute('aria-expanded', 'false'); toggle.setAttribute('aria-label', 'Open navigation'); backdrop.hidden = true; syncNavAccess(); if (focus) toggle.focus(); }
  toggle.onclick = () => { const opened = !document.body.classList.contains('hb-admin-nav-open'); document.body.classList.toggle('hb-admin-nav-open', opened); toggle.setAttribute('aria-expanded', String(opened)); toggle.setAttribute('aria-label', opened ? 'Close navigation' : 'Open navigation'); backdrop.hidden = !opened; syncNavAccess(); if (opened) sidebar.querySelector('a')?.focus(); };
  backdrop.onclick = () => closeNav(true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') { if (account.open) { account.open = false; accountLabel.focus(); } if (document.body.classList.contains('hb-admin-nav-open')) closeNav(true); } });
  sidebar.addEventListener('click', event => { if (event.target.closest('a')) closeNav(); });
  document.addEventListener('click', event => { if (!account.contains(event.target)) account.open = false; });
  const footer = make('footer', undefined, 'hb-admin-bottom'); footer.id = 'hb-admin-footer';
  footer.append(make('strong', 'HB · ADIGUN CONTROL'));
  const footerBrands = make('nav'); footerBrands.setAttribute('aria-label', 'Company brands');
  for (const [icon, name] of brands) footerBrands.append(link(icon + ' ' + name, '/?brand=' + encodeURIComponent(name) + '#products'));
  const top = button('↑', 'Back to top'); top.onclick = () => { window.scrollTo({top: 0, behavior: 'instant'}); document.querySelector('.os-main')?.scrollTo({top: 0}); identity.focus({preventScroll: true}); };
  footer.append(footerBrands, link('Public website ↗', 'https://hephzibahbehulah.com/'), top);
  document.querySelectorAll('.os-footer, .hb-platform-footer, .site-footer').forEach(node => node.remove()); document.body.append(footer);
  if (!operations) bindWorkspace(sidebar);
  function current() {
    for (const node of global.querySelectorAll('a')) { const url = new URL(node.href); if (operations && url.hash === (location.hash || '#overview')) node.setAttribute('aria-current', 'page'); else node.removeAttribute('aria-current'); }
    for (const node of workspaceNav.querySelectorAll('a')) { if (node.pathname.replace(/\/$/, '') === location.pathname.replace(/\/$/, '')) node.setAttribute('aria-current', 'page'); }
  }
  window.addEventListener('hashchange', () => { current(); if (operations) window.scrollTo({top: 0, behavior: 'instant'}); }); current();
  fetch('/api/admin/security/session', {credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: {accept: 'application/json'}, signal: AbortSignal.timeout(15000)})
    .then(async response => { if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) throw Error(); return response.json(); })
    .then(({session}) => {
      requireSession(session);
      sessionState.textContent = session.email + ' · ' + session.role + (session.expiresAt ? ' · expires ' + new Date(session.expiresAt).toLocaleString() : '');
      accountLabel.textContent = '● Account'; account.dataset.verified = 'true'; root.dataset.adminRole = session.role;
      workspaceNav.hidden = session.role !== 'Owner';
      if (session.expiresAt) setTimeout(() => { account.dataset.verified = 'false'; accountLabel.textContent = '○ Account'; sessionState.textContent = 'Session expired. Sign in again to continue.'; workspaceNav.hidden = true; }, Math.max(0, Date.parse(session.expiresAt) - Date.now()));
      for (const node of global.querySelectorAll('a')) { const hash = new URL(node.href).hash; if (session.role === 'Viewer' && !['#overview', '#releases'].includes(hash) || session.role === 'Operator' && ['#assets', '#products', '#content', '#connections'].includes(hash)) node.hidden = true; }
    }).catch(() => { sessionState.textContent = 'Session unverified. Private requests remain protected by the server.'; accountLabel.textContent = '○ Account'; workspaceNav.hidden = true; });
  queueMicrotask(() => window.dispatchEvent(new CustomEvent('hb-admin-brand', {detail: {brand}})));
}
function bindWorkspace(sidebar) {
  const content = document.querySelector('.os-content'); if (!content) return;
  const sections = [...content.querySelectorAll('section[id]')].filter(section => !section.parentElement.closest('section[id]'));
  const home = document.getElementById('dashboard') || document.getElementById('overview') || document.getElementById('tool-lab-overview') || sections[0];
  if (!home) return;
  function sync() {
    let id = location.hash.slice(1); try { id = decodeURIComponent(id); } catch {}
    if (id === 'users-signins') { location.replace('/#users'); return; }
    if (id === 'security-releases') { location.replace('/#siem'); return; }
    if (id === 'ebookVault' && !document.getElementById(id)) { location.replace('/admin/cyber-os/#ebookVault'); return; }
    if (id === 'formulas' && location.pathname.includes('cyber-os')) { location.replace('/admin/tools/#formulas'); return; }
    const anchor = document.getElementById(id);
    const view = sections.find(section => section === anchor || section.contains(anchor)) || home;
    for (const section of sections) section.hidden = section !== view;
    for (const node of sidebar.querySelectorAll('a[href]')) { const url = new URL(node.href); if (url.pathname === location.pathname && url.hash === '#' + view.id) { node.setAttribute('aria-current', 'location'); const group = node.closest('details'); if (group) group.open = true; } else if (!node.closest('.hb-admin-global-nav')) node.removeAttribute('aria-current'); }
    if (anchor) anchor.scrollIntoView({block: 'start'}); else window.scrollTo({top: 0, behavior: 'instant'});
  }
  document.addEventListener('click', event => { const node = event.target.closest('a[href^="#"]'); if (node && node.hash) node.href = location.pathname + location.search + node.hash; }, true);
  window.addEventListener('hashchange', sync); sync();
  document.getElementById('globalSearch')?.addEventListener('input', event => { if (event.target.value.trim() && document.getElementById('cybersecurity-tools-academy')) { for (const section of sections) section.hidden = section.id !== 'cybersecurity-tools-academy'; } }, true);
}
