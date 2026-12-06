import {ADMIN_VIEWS, OWNER_VIEWS, OPERATOR_VIEWS, permittedView, incidentSummary, validationSummary, repositoryRecord, catalogueProduct, filterCatalogueProducts, replaceQueue, safeEvidenceUrl, requireSession, readAdminJson} from './operations-model.js';

const element = (id) => document.getElementById(id);
const host = location.hostname;
const adminHosts = {Preview: 'admin-preview.hephzibahbehulah.com', Production: 'admin.hephzibahbehulah.com'};
const supportedHost = Object.values(adminHosts).includes(host);
// Local previews must supply explicit mocked private endpoints; never fabricate a verified owner.
const environment = host === adminHosts.Production ? 'Production' : 'Preview';
const environmentSelect = element('environment');
environmentSelect.value = environment;

const data = {rows: [], activity: [], accounts: [], report: null, repositories: [], products: [], release: null, signedIn: false, page: 1, nextPage: null, sourceStates: {}};
let selected = null;
let brandScope = 'all';
let refreshInProgress = false;
let requestGeneration = 0;
let pending = null;
let submitting = false;

function node(tag, value, className) {
  const item = document.createElement(tag);
  if (value !== undefined) item.textContent = value;
  if (className) item.className = className;
  return item;
}

function icon(id) {
  const namespace = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(namespace, 'svg');
  const use = document.createElementNS(namespace, 'use');
  use.setAttribute('href', '#' + id);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}

function button(title, onClick, className) {
  const control = node('button', title, className);
  control.type = 'button';
  control.addEventListener('click', onClick);
  return control;
}

async function read(path, options = {}) {
  const generation = requestGeneration;
  try {
    const result = await readAdminJson(path, options);
    if (generation !== requestGeneration) throw new Error('Session changed before evidence returned.');
    return result;
  }
  catch (error) {
    if (error.status === 401) expireSession();
    throw error;
  }
}

function expireSession() {
  requestGeneration++;
  data.signedIn = false;
  data.rows = []; data.activity = []; data.accounts = []; data.report = null; data.release = null; data.incidents = null; data.repositories = []; data.products = [];
  selected = null; pending = null;
  showAccess('Session expired');
  element('subtitle').textContent = 'Session expired. Sign in again to view private evidence.';
  renderQueue(); renderReview(null);
  if (element('confirmation').open && !submitting) element('confirmation').close();
  renderView();
}

function showAccess(state, role = '—') {
  element('role').textContent = role;
  element('access').classList.toggle('verified', state === 'Access verified');
  element('access').lastElementChild.textContent = state;
}

function feedback(message = '') {
  const status = element('feedback');
  status.textContent = message;
  status.hidden = !message;
}

function activityList(records, includeDetails = false) {
  if (!records.length) return [node('li', data.auditAvailable ? 'No account operations returned in this source window.' : 'Account operation source unavailable.')];
  return records.map(({title, context, target, reason}) => {
    const entry = node('li');
    const text = node('span');
    text.append(node('strong', title), node('small', context));
    if (includeDetails && target) text.append(node('small', 'Target ' + target));
    if (includeDetails && reason) text.append(node('small', 'Reason ' + reason));
    entry.append(icon('log'), text);
    return entry;
  });
}

function selectItem(item) {
  selected = item.id;
  feedback();
  for (const control of element('queue').querySelectorAll('button')) {
    control.setAttribute('aria-pressed', String(control.dataset.item === selected));
  }
  renderReview(item);
}

function renderQueue() {
  const rows = data.rows.map((item) => {
    const row = node('tr');
    const label = node('td');
    const control = button(item.title, () => selectItem(item));
    control.dataset.item = item.id;
    control.setAttribute('aria-pressed', String(item.id === selected));
    label.append(control);
    const status = node('td');
    status.append(node('span', item.status, 'status ' + (item.tone || '')));
    row.append(label, node('td', item.environment), status);
    return row;
  });
  if (!rows.length) {
    const row = node('tr');
    const message = node('td', data.signedIn ? 'No attention items returned by the connected sources. Check source coverage before drawing conclusions.' : 'Waiting for verified records.');
    message.colSpan = 3;
    row.append(message);
    rows.push(row);
  }
  element('queue').replaceChildren(...rows);
  element('activity').replaceChildren(...activityList(data.activity.slice(0, 5)));
}

function renderReview(item) {
  const review = element('review-content');
  review.replaceChildren();
  if (!item) {
    review.append(node('p', 'Select an item to view its details.'));
    return;
  }
  review.append(node('h3', item.title));
  const details = node('dl');
  const fields = [['Environment', item.environment]];
  if (item.email) fields.push(['Target', item.email], ['Effect', item.action === 'allow_login' ? 'Allow new sign-ins' : 'Pause new sign-ins for 24 hours'], ['Requested by', element('role').textContent]);
  else fields.push(['Status', item.status]);
  for (const [label, value] of fields) {
    const field = node('div');
    field.append(node('dt', label), node('dd', value));
    details.append(field);
  }
  review.append(details);
  if (item.description) review.append(node('p', item.description));
  if (item.approval) {
    renderValidationApproval(review, item.approval);
    return;
  }
  if (!item.action) return;
  review.append(node('p', 'Confirm the exact account change and supply an audit reason.', 'note'));
  const approve = button('Review account change', () => openConfirmation(item), 'primary');
  approve.disabled = !data.signedIn || (environment === 'Preview' && !data.previewAccountWrites);
  review.append(approve, button('Reject', () => {
    selected = null;
    renderReview(null);
    feedback('Review dismissed; no account change requested.');
  }));
  if (environment === 'Preview' && !data.previewAccountWrites) review.append(node('p', 'Account changes are disabled on protected preview.'));
}

function renderValidationApproval(review, run) {
  const confirmation = 'RERUN ' + run.id + ' ATTEMPT ' + run.attempt;
  const label = node('label', 'Type ' + confirmation + ' to approve or reject');
  const input = node('input');
  input.autocomplete = 'off';
  label.append(input);
  review.append(label);
  const statuses = {
    'awaiting-decision': 'Awaiting owner decision.',
    rejected: 'Rejected. No rerun requested.',
    dispatching: 'Approval recorded. Checking whether GitHub accepted the request.',
    submitted: 'GitHub accepted the request. Check for a new attempt.',
    unconfirmed: 'GitHub has not confirmed a new attempt.',
    failed: 'GitHub rejected the rerun request.',
    verified: 'GitHub reports a new run attempt.'
  };
  async function decide(decision) {
    if (decision !== 'status' && input.value !== confirmation) {
      feedback('Enter the exact confirmation.');
      return;
    }
    const controls = [...review.querySelectorAll('button')];
    controls.forEach(control => { control.disabled = true; });
    try {
      const outcome = await read('/api/admin/approvals', {
        method: 'POST', headers: {'content-type': 'application/json'},
        body: JSON.stringify({action: 'rerun_failed_validation', decision, runId: run.id,
          attempt: run.attempt, commit: run.commit, confirmation})
      });
      feedback(statuses[outcome.status] || 'Approval outcome unavailable.');
      if (outcome.status !== 'awaiting-decision') {
        controls[0].hidden = true;
        controls[1].hidden = true;
        label.hidden = true;
      }
    } catch (error) {
      feedback(error.message);
    } finally {
      controls.forEach(control => { control.disabled = false; });
    }
  }
  review.append(button('Approve action', () => decide('approve'), 'primary'),
    button('Reject', () => decide('reject')), button('Check outcome', () => decide('status')));
}

function reviewValidation(run) {
  selectItem({
    id: 'rerun-' + run.id, title: 'Rerun failed Admin validation jobs', environment,
    status: 'Run #' + run.id + ' · attempt ' + run.attempt,
    description: 'Rerun failed validation jobs for ' + run.commit + '.',
    approval: run
  });
}

function openConfirmation(item) {
  pending = {...item, requestId: crypto.randomUUID()};
  const confirmation = (item.action === 'allow_login' ? 'ALLOW LOGIN ' : 'PAUSE LOGIN ') + item.email;
  element('confirm-form').reset();
  element('confirm-error').textContent = '';
  element('confirm-instructions').textContent = 'Type ' + confirmation + '. Existing access tokens may remain valid until expiry.';
  element('confirmation').showModal();
}

element('cancel').addEventListener('click', () => element('confirmation').close());
element('confirmation').addEventListener('cancel', (event) => {
  if (submitting) event.preventDefault();
});
element('confirm-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!pending || (environment === 'Preview' && !data.previewAccountWrites) || !data.signedIn || submitting) return;
  const item = pending;
  const confirmation = element('confirm-value').value;
  const reason = element('confirm-reason').value.trim();
  const expected = (item.action === 'allow_login' ? 'ALLOW LOGIN ' : 'PAUSE LOGIN ') + item.email;
  if (confirmation !== expected || reason.length < 10) {
    element('confirm-error').textContent = 'Enter the exact confirmation and a reason of at least 10 characters.';
    return;
  }
  submitting = true;
  const controls = [...event.currentTarget.querySelectorAll('button')];
  controls.forEach((control) => { control.disabled = true; });
  try {
    const result = await read('/api/admin/accounts', {
      method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({user_id: item.id, action: item.action, confirmation, reason, request_id: item.requestId})
    });
    element('confirmation').close();
    selected = null;
    renderReview(null);
    feedback([result.message, result.audit_warning, result.request_id && 'Request ' + result.request_id].filter(Boolean).join(' '));
    await Promise.allSettled([loadAccounts(data.page), loadAudit()]);
  } catch {
    element('confirm-error').textContent = 'Review the account and audit log for request ' + item.requestId + ' before starting another operation.';
  } finally {
    submitting = false;
    controls.forEach((control) => { control.disabled = false; });
  }
});

const accountState = (account) => Date.parse(account.banned_until) > Date.now();
function accountItem(account) {
  const paused = accountState(account);
  return {id: account.id, title: paused ? 'Restore account sign-ins' : 'Pause account sign-ins',
    environment, status: 'Needs confirmation', tone: 'warning', email: account.email,
    action: paused ? 'allow_login' : 'pause_login_24h'};
}

async function loadAccounts(page = 1) {
  try {
    const result = await read('/api/admin/accounts?page=' + page);
    data.previewAccountWrites = environment === 'Preview' && result.isolated_preview_writes === true;
    if (!Array.isArray(result.users)) throw new Error('Account source returned an invalid user list');
    data.accountsAvailable = true;
    data.accounts = result.users;
    data.page = page;
    data.nextPage = Number(result.next_page) > page ? Number(result.next_page) : null;
    const paused = data.accounts.filter((account) => !account.owner && account.email && accountState(account));
    data.rows = [...paused.map(accountItem), ...data.rows.filter((row) => !row.action)];
    element('accounts-summary').textContent = paused.length + ' paused on this page';
  } catch {
    data.previewAccountWrites = false;
    data.accountsAvailable = false;
    data.accounts = [];
    data.nextPage = null;
    data.rows = data.rows.filter((row) => !row.action);
    element('accounts-summary').textContent = 'Account feed unavailable';
  }
  renderQueue();
  if (location.hash === '#users') renderView();
}

async function loadAudit() {
  try {
    const result = await read('/api/admin/accounts/operations');
    if (!Array.isArray(result.operations)) throw new Error('Invalid account operation source');
    data.auditAvailable = true;
    data.activity = result.operations.map((record) => ({
      title: ({allow_login: 'Restore sign-ins', pause_login_24h: 'Pause sign-ins'}[record.action] || 'Account operation: ' + String(record.action || 'Unknown action')) + ' · ' + String(record.status || 'Unknown result'),
      context: [record.actor_email, new Date(record.created_at).toLocaleString(), environment, record.id && 'Request ' + record.id].filter(Boolean).join(' · '),
      createdAt: record.created_at,
      status: record.status,
      requestId: record.id,
      target: record.target_user_id,
      reason: record.reason
    }));
  } catch {
    data.auditAvailable = false;
    data.activity = [];
  }
  renderQueue();
  if (location.hash === '#audit' || location.hash === '#siem') renderView();
}

async function loadRelease() {
  try {
    data.release = await read('/api/admin/releases');
    const {commit, verification} = data.release;
    if (!commit) throw new Error('Build identity missing');
    const [status, tone] = validationSummary(verification);
    element('releases-summary').textContent = 'Build ' + commit.slice(0, 8);
    data.rows = replaceQueue(data.rows, {id: 'commit', title: 'Deployed Admin build', environment, status, tone, description: commit});
    const review = new URLSearchParams(location.search).get('review');
    if (review && data.role === 'Owner') {
      const candidate = data.release.approvalCandidates?.find(run => review === run.id + ':' + run.attempt);
      if (candidate) reviewValidation(candidate);
      else feedback('This preview validation attempt is unavailable or no longer eligible.');
    }
  } catch {
    data.release = null;
    data.rows = data.rows.filter(row => row.id !== 'commit');
    element('releases-summary').textContent = 'Build identity unavailable';
  }
  renderQueue();
  if (location.hash === '#releases' || location.hash === '#siem') renderView();
}

async function loadIncidents() {
  try {
    data.incidents = await read('/api/admin/incidents');
    element('incidents-summary').textContent = incidentSummary(data.incidents);
    data.rows = data.rows.filter(row => row.id !== 'access-denials');
    if (data.incidents.status === 'observed') {
      const count = data.incidents.events.length;
      if (count) data.rows = replaceQueue(data.rows, {
        id: 'access-denials', title: 'Cloudflare Access denials', environment,
        status: 'Review', tone: 'warning', description: count + ' denied authentication attempts in the latest records. A denial is not proof of compromise.'
      });
    }
  } catch {
    data.incidents = null;
    data.rows = data.rows.filter(row => row.id !== 'access-denials');
    element('incidents-summary').textContent = 'Feed unavailable';
  }
  renderQueue();
  if (location.hash === '#incidents' || location.hash === '#siem') renderView();
}

const securitySources = ['Cloudflare Access', 'Supabase account audit', 'GitHub Actions'];
let eventSource = 'All sources';

function renderSecurityEvents(detail) {
  const coverage = node('ul', undefined, 'event-coverage');
  const edge = data.incidents;
  const release = data.release;
  const state = [
    edge?.status === 'observed' ? (edge.truncated ? 'Latest 100 account events scanned' : 'Last 24 hours queried') : 'Feed unavailable',
    data.auditAvailable ? 'Latest 50 account operations queried' : 'Feed unavailable',
    release?.commit && release.verification !== 'unavailable' ? 'Deployed commit validation queried' : 'Feed unavailable'
  ];
  securitySources.forEach((source, index) => {
    const row = node('li');
    row.append(node('strong', source), node('small', state[index]));
    coverage.append(row);
  });
  const label = node('label', 'Filter by source');
  const filter = node('select');
  for (const name of ['All sources', ...securitySources]) {
    const option = node('option', name);
    filter.append(option);
  }
  filter.value = eventSource;
  label.append(filter);
  detail.append(coverage, label);
  const cloudflare = (edge?.events || []).map(event => ({
    source: securitySources[0], title: 'Access denied', timestamp: event.createdAt, reference: event.rayId, url: edge.source
  }));
  const account = data.activity.map(event => ({
    source: securitySources[1], title: event.title, timestamp: event.createdAt, reference: event.requestId, url: '#audit'
  }));
  const workflowRuns = new Map([...(release?.runs || []), ...(release?.approvalCandidates || [])].map(run => [run.id, run]));
  const github = [...workflowRuns.values()].map(run => ({
    source: securitySources[2], title: (run.rehearsal ? 'Approval rehearsal' : 'Admin validation') + ' · ' + (run.conclusion || run.status),
    timestamp: run.createdAt, reference: '#' + run.id, url: run.url
  }));
  const events = [...cloudflare, ...account, ...github].filter(event => Number.isFinite(Date.parse(event.timestamp)))
    .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  const timeline = node('ul', undefined, 'activity security-events');
  function showEvents() {
    const records = events.filter(event => eventSource === 'All sources' || event.source === eventSource);
    timeline.replaceChildren();
    for (const event of records) {
      const row = node('li');
      const text = node('span');
      text.append(node('strong', event.title), node('small', new Date(event.timestamp).toLocaleString() + ' · ' + event.source));
      if (event.url) {
        const link = node('a', event.reference || 'Open source');
        const target = safeEvidenceUrl(event.url, {internal: true});
        if (target) { link.href = target; text.append(link); }
      }
      row.append(icon('shield'), text);
      timeline.append(row);
    }
    if (!records.length) timeline.append(node('li', 'No events returned for the selected source.'));
  }
  filter.addEventListener('change', () => { eventSource = filter.value; showEvents(); });
  showEvents();
  detail.append(timeline);
}

function evidenceTable(headers, rows) {
  const box = node('div', undefined, 'table-box');
  const table = node('table');
  const head = node('thead'); const heading = node('tr');
  for (const title of headers) { const cell = node('th', title); cell.scope = 'col'; heading.append(cell); }
  head.append(heading); const body = node('tbody');
  for (const values of rows) {
    const row = node('tr');
    for (const value of values) { const cell = node('td'); cell.append(value instanceof Node ? value : node('span', value ?? 'Unavailable')); row.append(cell); }
    body.append(row);
  }
  table.append(head, body); box.append(table); return box;
}
function sourceMessage(key, emptyMessage) {
  const source = data.sourceStates[key];
  if (source?.status === 'loading') return 'Loading private evidence…';
  if (source?.status === 'error') return source.message + ' No successful evidence is available.';
  return emptyMessage;
}
async function loadSecurityReport() {
  if (data.role !== 'Owner' || !data.signedIn) return;
  data.sourceStates.security = {status: 'loading'};
  try {
    const report = await read('/api/admin/security');
    if (!Array.isArray(report.surface) || !Array.isArray(report.coverage) || !Array.isArray(report.signals)) throw new Error('Invalid security evidence response');
    data.report = report;
    data.sourceStates.security = {status: 'ready', checkedAt: report.observedAt};
  } catch (error) {
    data.report = null;
    data.sourceStates.security = {status: 'error', message: error.message};
  }
  renderView();
}
async function loadRepositories() {
  if (data.role !== 'Owner' || !data.signedIn) return;
  data.sourceStates.repositories = {status: 'loading'};
  try {
    const inventory = await read('/api/admin/repositories');
    if (!Array.isArray(inventory.repositories)) throw new Error('Invalid repository inventory');
    data.repositories = inventory.repositories.map(repositoryRecord).filter(Boolean);
    data.repositoryCoverage = inventory.coverage || 'Credential coverage was not supplied.';
    data.sourceStates.repositories = {status: 'ready', checkedAt: new Date().toISOString()};
  } catch (error) {
    data.repositories = [];
    data.sourceStates.repositories = {status: 'error', message: error.message};
  }
  renderView();
}
async function loadProducts() {
  if (data.role !== 'Owner' || !data.signedIn) return;
  data.sourceStates.products = {status: 'loading'};
  try {
    const catalogue = await read('/api/admin/products');
    if (!Array.isArray(catalogue.products)) throw new Error('Invalid public catalogue evidence');
    const products = catalogue.products.map(catalogueProduct);
    if (products.some(product => !product)) throw new Error('Public catalogue contains an invalid product declaration');
    data.products = products;
    data.productCoverage = typeof catalogue.coverage === 'string' ? catalogue.coverage : 'Public catalogue declarations only; not live health or administration capability.';
    data.productSource = safeEvidenceUrl(catalogue.source);
    data.sourceStates.products = {status: 'ready', checkedAt: catalogue.observedAt};
  } catch (error) {
    data.products = [];
    data.sourceStates.products = {status: 'error', message: error.message};
  }
  renderView();
}
async function navigate() {
  renderView();
  if (!data.signedIn) return;
  const view = permittedView(location.hash.slice(1), data.role);
  if (['assets', 'connections', 'siem'].includes(view) && data.role === 'Owner' && !data.sourceStates.security) await loadSecurityReport();
  if (view === 'products') await Promise.allSettled([
    ...(!data.sourceStates.products ? [loadProducts()] : []),
    ...(!data.sourceStates.repositories ? [loadRepositories()] : [])
  ]);
}
async function refreshView(view) {
  if (!data.signedIn || refreshInProgress) return;
  refreshInProgress = true; renderView();
  try {
    const tasks = ({users: () => [loadAccounts(data.page)], audit: () => [loadAudit()],
      releases: () => [loadRelease()], incidents: () => [loadIncidents()],
      siem: () => [loadIncidents(), loadAudit(), loadRelease(), ...(data.role === 'Owner' ? [loadSecurityReport()] : [])],
      assets: () => [loadSecurityReport()], products: () => [loadProducts(), loadRepositories()],
      connections: () => [loadSecurityReport(), loadIncidents(), loadAudit(), loadRelease()],
      content: () => []})[view];
    await Promise.allSettled(tasks ? tasks() : []);
  } finally { refreshInProgress = false; renderView(); }
}
function renderProtection(detail) {
  detail.append(node('h2', 'Passive protection evidence'));
  const report = data.report;
  if (!report) { detail.append(node('p', sourceMessage('security', 'Security report not checked.'))); return; }
  const signals = node('ul', undefined, 'activity');
  for (const signal of report.signals) signals.append(node('li', String(signal.level || 'review').toUpperCase() + ' · ' + String(signal.message || 'Source finding')));
  if (!report.signals.length) signals.append(node('li', 'No review signals returned by these checks. This is not a guarantee of security.'));
  detail.append(node('p', 'Checked ' + new Date(report.observedAt).toLocaleString() + '. Observation does not itself block requests.'), signals);
  detail.append(node('h3', 'Supported protection boundary'), node('p', 'Cloudflare Access and each product’s own authorization enforce access. This dashboard does not add a firewall, scanner, vulnerability feed or automatic containment rule.'));
}
function renderAssets(detail) {
  detail.append(node('p', 'First-party passive reconnaissance: bounded HTTPS checks of the explicitly configured published routes. No arbitrary target input, port scan, DNS mutation or remote shell is provided.'));
  const report = data.report;
  if (!report) { detail.append(node('p', sourceMessage('security', 'Asset evidence not checked.'))); return; }
  detail.append(node('p', 'Observed ' + new Date(report.observedAt).toLocaleString()));
  const rows = report.surface.map(asset => {
    const link = node('a', asset.label || 'Configured route');
    const href = safeEvidenceUrl(asset.url);
    if (href) link.href = href;
    const headers = Object.entries(asset.securityHeaders || {});
    return [link, asset.status ?? 'Unreachable', headers.filter(([, value]) => value === true).length + ' / ' + headers.length + ' reported headers',
      (asset.findings || []).map(finding => finding.label).join('; ') || 'No findings in this check'];
  });
  if (rows.length) detail.append(evidenceTable(['Approved route', 'HTTP', 'Header checks', 'Evidence'], rows));
  else detail.append(node('p', 'No configured asset observations returned.'));
  detail.append(node('h2', 'Release and integrity context'), node('p', 'Public deployed commit: ' + (report.build?.commitHash || 'Unavailable')),
    node('p', 'Admin build: ' + (report.adminBuild?.commitHash || 'Unavailable')),
    node('p', 'Repository baseline: ' + (report.source?.repository || 'Unavailable') + ' · ' + (report.source?.mainCommit || 'Unverified')));
  const integrity = Array.isArray(report.integrity) ? report.integrity : [];
  if (integrity.length) detail.append(evidenceTable(['Asset', 'Result', 'Baseline'], integrity.map(asset => [asset.path, asset.status, asset.source || asset.reason || 'Unavailable'])));
  detail.append(node('p', 'This is not a complete domain/Worker inventory. Route ownership, certificate expiry, DNS baselines and additional product checks require verified provider contracts before they can be shown. A missing header or version mismatch is a finding to investigate, not proof of compromise.'));
}
function renderProducts(detail) {
  detail.append(node('h2', 'Published product declarations'));
  detail.append(node('p', 'Brand scope: ' + (brandScope === 'all' ? 'All brands' : brandScope) + '. Product brands below come from the canonical public catalogue; no mapping is inferred from repository names.'));
  if (data.sourceStates.products?.status !== 'ready') detail.append(node('p', sourceMessage('products', 'Public catalogue evidence not checked.')));
  else {
    detail.append(node('p', data.productCoverage));
    const observed = data.sourceStates.products.checkedAt;
    if (Number.isFinite(Date.parse(observed))) detail.append(node('p', 'Catalogue observed ' + new Date(observed).toLocaleString()));
    if (data.productSource) { const source = node('a', 'Open canonical catalogue JSON'); source.href = data.productSource; detail.append(source); }
    const label = node('label', 'Find a product'); const input = node('input'); input.type = 'search'; input.placeholder = 'Product name or public description'; input.value = data.productSearch || ''; label.append(input);
    const count = node('p'); const results = node('div'); results.className = 'product-catalogue-results';
    const draw = () => {
      data.productSearch = input.value;
      const matches = filterCatalogueProducts(data.products, brandScope, input.value);
      count.textContent = matches.length + ' matching product declarations of ' + data.products.length + ' returned by this catalogue.';
      results.replaceChildren();
      if (!matches.length) { results.append(node('p', 'No published declarations match this brand and search. This is not a list of planned or unlisted repositories.')); return; }
      results.append(evidenceTable(['Product', 'Brand', 'Public description', 'Website'], matches.map(product => {
        const link = node('a', 'Open ' + product.name); link.href = product.url;
        return [product.name, product.division, product.description, link];
      })));
    };
    input.addEventListener('input', draw); detail.append(label, count, results); draw();
    detail.append(node('p', 'Publication in the catalogue is a declaration, not a live health check or proof of an administrative adapter. Each product keeps its independent repository and runtime.'));
  }
  detail.append(node('h2', 'GitHub repository inventory'), node('p', 'Separate inventory: visibility and repository presence do not establish launch status. The GitHub endpoint supplies no verified brand mapping; these repositories remain unclassified and are not filtered by the product brand controls.'));
  if (data.sourceStates.repositories?.status !== 'ready') { detail.append(node('p', sourceMessage('repositories', 'Repository inventory not checked.'))); return; }
  detail.append(node('p', data.repositoryCoverage));
  const label = node('label', 'Find a repository'); const input = node('input'); input.type = 'search'; input.placeholder = 'Repository name'; input.value = data.repositorySearch || ''; label.append(input);
  const results = node('div'); results.className = 'repository-inventory-results'; const count = node('p');
  const draw = () => {
    data.repositorySearch = input.value;
    const query = input.value.toLocaleLowerCase().trim();
    const matches = data.repositories.filter(repo => repo.name.toLocaleLowerCase().includes(query));
    count.textContent = matches.length + ' repositories returned in this credential’s inventory.';
    results.replaceChildren();
    if (!matches.length) { results.append(node('p', 'No repositories match this search.')); return; }
    results.append(evidenceTable(['Repository', 'Visibility', 'Classification'], matches.map(repo => {
      const link = node('a', repo.name); link.href = repo.url;
      return [link, repo.visibility, 'Not supplied by source'];
    })));
  };
  input.addEventListener('input', draw); detail.append(label, count, results); draw();
  detail.append(node('p', 'Product-specific release/account adapters are not connected by these lists alone. No blanket “manage all products” controls are exposed.'));
}
function renderConnections(detail) {
  const rows = [
    ['Cloudflare Access session', data.signedIn ? 'Verified current identity' : 'Unverified', 'This application’s session; MFA policy state is not inferred.'],
    ['Cloudflare Access denial records', data.incidents?.status === 'observed' ? 'Queried' : data.incidents?.status === 'not-configured' ? 'Not connected' : 'Unavailable', 'This hostname; returned account records and reported time window only.'],
    ['Account operations', data.auditAvailable ? 'Queried' : 'Unavailable', 'Configured Supabase account-service records, not all product databases.'],
    ['Admin validation evidence', data.release?.commit ? validationSummary(data.release.verification)[0] : 'Unavailable', 'Exact Admin build commit; no general deployment control.'],
    ['Public product declarations', data.sourceStates.products?.status === 'ready' ? 'Queried' : data.sourceStates.products?.status === 'error' ? 'Unavailable' : 'Not checked', 'Canonical public catalogue; not health or administrative authority.'],
    ['Passive public-surface report', data.report ? 'Queried' : 'Not available', 'Only explicitly configured HTTPS routes and integrity targets.'],
    ['WAF / bot / injection event feed', 'Not connected by this interface', 'No attack totals, policy changes or containment claims.'],
    ['Vulnerability / IP reputation / geo signals', 'Not connected', 'Requires an explicitly reviewed supported source.']
  ];
  detail.append(evidenceTable(['Source', 'Observed state', 'Coverage'], rows));
  if (data.report?.coverage) {
    detail.append(node('h2', 'Security report source notes')); const notes = node('ul');
    for (const line of data.report.coverage) notes.append(node('li', line));
    detail.append(notes);
  }
  detail.append(node('p', 'Connection checks are read-only. This page never displays credential values or changes provider policies. Additional integrations need permission, plan and retention verification.'));
}
function renderContent(detail) {
  detail.append(node('p', 'Public metadata and learning content must be reviewed separately from private operations. No account data, investigation evidence, internal logs or credentials should enter a public catalogue.'));
  const links = node('ul');
  for (const [label, href] of [['Review existing portfolio media', '/admin/#portfolio'], ['Review source-backed knowledge', '/admin/tools/#knowledgeLibrary'], ['Open the public product catalogue', 'https://hephzibahbehulah.com/products']]) {
    const entry = node('li'); const link = node('a', label); link.href = href; entry.append(link); links.append(entry);
  }
  detail.append(links, node('h2', 'Publication boundary'), node('p', 'The existing portfolio is a review surface, not proof of current release status. Approved public metadata and each product’s actual successful publisher remain the source of truth. No new public extraction or content-publishing API is implemented here.'),
    node('h2', 'Existing repository destinations'), node('p', 'Cyber learning → assess AdigunCyberSpace; data/ML projects → assess AdigunMachineLearning; waveform learning → assess AdigunOscilloscope. Preserve their existing work and coming-soon state until tested and actually released.'));
}

const titles = ADMIN_VIEWS;
function renderView() {
  const key = location.hash.slice(1);
  const view = data.signedIn ? permittedView(key, data.role) : 'overview';
  element('page-title').textContent = titles[view];
  element('overview').hidden = view !== 'overview';
  const detail = element('detail-view');
  detail.hidden = view === 'overview';
  detail.replaceChildren();
  for (const link of document.querySelectorAll('.sidebar nav a[href^="#"]')) {
    if (link.hash === '#' + view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (view === 'users') {
    const list = node('ul');
    for (const account of data.accounts) {
      const row = node('li', (account.email || account.id) + ' · ' + (account.owner ? 'Protected owner' : accountState(account) ? 'Paused' : 'Sign-ins allowed'));
      if (!account.owner && account.email) {
        row.append(document.createTextNode(' '), button('Review account', () => selectItem(accountItem(account))));
      }
      list.append(row);
    }
    detail.append(list);
    {
      if (!data.accounts.length) detail.append(node('p', data.accountsAvailable ? 'No users returned on this account page.' : 'Account source unavailable; no user count can be inferred.'));
      detail.append(node('p', 'This is the currently configured account service, not a unified account database for every product.'));
      if (data.page > 1) detail.append(button('Previous page', () => loadAccounts(data.page - 1)));
      if (data.nextPage) detail.append(button('Next page', () => loadAccounts(data.nextPage)));
    }
  }
  if (view === 'releases') {
    detail.append(node('p', data.release?.commit || 'Deployed build identity unavailable.'));
    detail.append(node('p', 'This view reports Admin validation and build identity. A successful validation is not proof of a new production deployment.'));
    if (data.release?.commit) {
      detail.append(node('p', 'Checked ' + new Date(data.release.checkedAt).toLocaleString()));
      if (!data.release.runs.length) detail.append(node('p', data.release.verification === 'unavailable' ? 'GitHub validation is unavailable.' : 'No GitHub validation run matched this commit.'));
      const runs = node('ul');
      for (const run of data.release.runs) {
        const entry = node('li');
        const link = node('a', 'GitHub validation #' + run.id);
        link.href = safeEvidenceUrl(run.url) || 'https://github.com/HephzibahBehulahHQ/AdigunControl/actions';
        entry.append(link, document.createTextNode(' · ' + (run.conclusion || run.status)));
        runs.append(entry);
      }
      detail.append(runs);
      const candidates = data.release.approvalCandidates;
      if (Array.isArray(candidates) && candidates.length) {
        detail.append(node('h2', 'Failed preview validations'));
        const failures = node('ul');
        for (const run of candidates) {
          const entry = node('li');
          const link = node('a', (run.rehearsal ? 'Approval rehearsal #' : 'GitHub run #') + run.id + ' · ' + run.commit.slice(0, 8));
          link.href = safeEvidenceUrl(run.url) || 'https://github.com/HephzibahBehulahHQ/AdigunControl/actions';
          entry.append(link, document.createTextNode(' '), button('Review failed jobs', () => reviewValidation(run)));
          failures.append(entry);
        }
        detail.append(failures);
      } else if (candidates === null) detail.append(node('p', 'Failed preview validations are unavailable.'));
    }
    const link = node('a', 'Open AdigunControl GitHub Actions');
    link.href = 'https://github.com/HephzibahBehulahHQ/AdigunControl/actions';
    detail.append(link);
  }
  if (view === 'incidents') {
    const incident = data.incidents;
    if (incident?.status === 'observed') {
      detail.append(node('p', 'Cloudflare Access denials for this hostname. Checked ' + new Date(incident.checkedAt).toLocaleString()));
      detail.append(node('p', incident.truncated ? 'Showing matches from the latest 100 account events in the last 24 hours.' : 'Showing matches from the last 24 hours.'));
      if (!incident.events.length) detail.append(node('p', 'No denials in the returned records.'));
      const events = node('ul');
      for (const event of incident.events) {
        events.append(node('li', new Date(event.createdAt).toLocaleString() + (event.rayId ? ' · Ray ID ' + event.rayId : '')));
      }
      detail.append(events);
    } else detail.append(node('p', 'Cloudflare Access denial feed is unavailable.'));
    if (incident?.source) {
      const link = node('a', 'Open Cloudflare Access logs');
      const source = safeEvidenceUrl(incident.source);
      if (source) { link.href = source; detail.append(link); }
    }
  }
  if (view === 'audit') {
    const list = node('ul', undefined, 'activity');
    list.append(...activityList(data.activity, true));
    detail.append(data.auditAvailable ? list : node('p', 'The account audit feed is unavailable.'));
  }
  if (view === 'siem') { renderSecurityEvents(detail); if (data.role === 'Owner') renderProtection(detail); }
  if (view === 'assets') renderAssets(detail);
  if (view === 'products') renderProducts(detail);
  if (view === 'connections') renderConnections(detail);
  if (view === 'content') renderContent(detail);
  if (view !== 'overview' && data.signedIn) {
    const toolbar = node('div', undefined, 'operations-toolbar');
    const refresh = button(refreshInProgress ? 'Refreshing…' : 'Refresh this view', () => refreshView(view));
    refresh.disabled = refreshInProgress;
    toolbar.append(refresh, node('small', 'On-demand evidence; no automatic scans or repeated polling.'));
    detail.prepend(toolbar);
  }
}

environmentSelect.addEventListener('change', () => {
  if (!supportedHost) { feedback('Environment switching is available only on the protected Admin hostnames.'); environmentSelect.value = environment; return; }
  const next = adminHosts[environmentSelect.value];
  if (next) location.assign('https://' + next + '/' + location.hash);
});
window.addEventListener('hashchange', navigate);
window.addEventListener('hb-admin-brand', event => {
  const brand = event.detail?.brand;
  brandScope = ['all', 'Elektroniker', 'Trading', 'AI', 'Evangelist', 'Politics'].includes(brand) ? brand : 'all';
  if (data.role === 'Owner' && location.hash !== '#products') location.hash = 'products';
  else renderView();
});
try {
  const brand = new URLSearchParams(location.search).get('brand') || sessionStorage.getItem('hb-admin-brand');
  if (['Elektroniker', 'Trading', 'AI', 'Evangelist', 'Politics'].includes(brand)) brandScope = brand;
} catch { /* Storage restrictions do not block private evidence. */ }
renderQueue();
renderView();
element('incidents-summary').textContent = 'Not checked';
try {
  const {session: candidate} = await read('/api/admin/security/session');
  const session = requireSession(candidate);
  data.role = session.role;
  data.signedIn = true;
  for (const link of document.querySelectorAll('.sidebar nav a[href^="#"]')) {
    const key = link.hash.slice(1);
    if (OWNER_VIEWS.has(key)) link.hidden = data.role !== 'Owner';
    if (OPERATOR_VIEWS.has(key)) link.hidden = data.role === 'Viewer';
  }
  if (data.role !== 'Owner') for (const link of document.querySelectorAll('.ai-link, .command-room-link')) link.hidden = true;
  if (data.role === 'Viewer') {
    element('activity').previousElementSibling.hidden = true;
    element('activity').hidden = true;
    element('accounts-summary').textContent = 'Not available to Viewer';
    element('incidents-summary').textContent = 'Not available to Viewer';
  }
  showAccess('Access verified', session.role);
  element('subtitle').textContent = 'Private source records · refresh on demand';
  if (session.expiresAt) setTimeout(expireSession, Math.max(0, Math.min(2147483647, Date.parse(session.expiresAt) - Date.now())));
  renderView();
  await Promise.allSettled(data.role === 'Viewer' ? [loadRelease()] : [loadAccounts(), loadAudit(), loadRelease(), loadIncidents()]);
  await navigate();
} catch (error) {
  showAccess('Access unverified');
  data.signedIn = false;
  element('subtitle').textContent = error.message || 'Unable to verify the current session.';
  element('accounts-summary').textContent = 'Unavailable';
  element('releases-summary').textContent = 'Unavailable';
  element('incidents-summary').textContent = 'Unavailable';
}
