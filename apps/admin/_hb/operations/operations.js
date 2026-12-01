const element = (id) => document.getElementById(id);
const host = location.hostname;
const adminHosts = {Preview: 'admin-preview.hephzibahbehulah.com', Production: 'admin.hephzibahbehulah.com'};
const sample = !Object.values(adminHosts).includes(host);
const environment = host === adminHosts.Production ? 'Production' : 'Preview';
const environmentSelect = element('environment');
environmentSelect.value = environment;

const sampleRows = [
  {id: 'restore', title: 'Restore test account', environment: 'Preview', status: 'Needs approval', tone: 'warning', email: 'test-account@example.com', action: 'allow_login'},
  {id: 'build', title: 'AdigunControl build', environment: 'Preview', status: 'Failed', tone: 'failed', description: 'The sample validation run failed.'},
  {id: 'commit', title: 'Verify deployed commit', environment: 'Production', status: 'Verified', tone: 'good', description: 'The sample deployment matches its release record.'}
];
const sampleActivity = [
  {title: 'Test account paused', context: 'Operator · Preview'},
  {title: 'Preview release check failed', context: 'Adigun AI · Preview'}
];
const data = {rows: sample ? [...sampleRows] : [], activity: sample ? [...sampleActivity] : [], accounts: [], report: null, release: null, signedIn: false, page: 1, nextPage: null};
let selected = sample ? 'restore' : null;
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
  const response = await fetch(path, {
    cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    signal: AbortSignal.timeout(45000), ...options
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Service unavailable');
  return payload;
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
  if (!records.length) return [node('li', sample ? 'No sample activity.' : 'No account operations returned.')];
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
    const message = node('td', data.signedIn ? 'No items available for review.' : 'Waiting for verified records.');
    message.colSpan = 3;
    row.append(message);
    rows.push(row);
  }
  element('queue').replaceChildren(...rows);
  element('activity').replaceChildren(...activityList(data.activity.slice(0, 5)));
}

function recordDecision(item, approved) {
  item.status = approved ? 'Approved' : 'Rejected';
  item.tone = approved ? 'good' : 'failed';
  data.activity.unshift({title: approved ? 'Test account restored' : 'Test account restore rejected', context: 'Operator · Preview'});
  element('accounts-summary').textContent = '0 awaiting review';
  renderQueue();
  renderReview(item);
  feedback('Sample decision recorded for this session.');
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
  if (item.email) fields.push(['Target', item.email], ['Effect', item.action === 'allow_login' ? 'Allow new sign-ins' : 'Pause new sign-ins for 24 hours'], ['Requested by', sample ? 'Operator' : element('role').textContent]);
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
  review.append(node('p', sample ? 'Drafted by Adigun AI' : 'Reviewed by the signed-in owner', 'note'));
  if (sample && item.status !== 'Needs approval') return;
  const approve = button('Approve action', () => sample ? recordDecision(item, true) : openConfirmation(item), 'primary');
  approve.disabled = !sample && (!data.signedIn || (environment === 'Preview' && !data.previewAccountWrites));
  review.append(approve, button('Reject', () => {
    if (sample) recordDecision(item, false);
    else {
      selected = null;
      renderReview(null);
      feedback('Review dismissed.');
    }
  }));
  if (!sample && environment === 'Preview' && !data.previewAccountWrites) review.append(node('p', 'Account changes are disabled on protected preview.'));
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
  if (!pending || sample || (environment === 'Preview' && !data.previewAccountWrites) || !data.signedIn || submitting) return;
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
    data.accounts = result.users || [];
    data.page = page;
    data.nextPage = Number(result.next_page) > page ? Number(result.next_page) : null;
    const paused = data.accounts.filter((account) => !account.owner && account.email && accountState(account));
    data.rows = [...paused.map(accountItem), ...data.rows.filter((row) => !row.action)];
    element('accounts-summary').textContent = paused.length + ' paused on this page';
  } catch {
    data.previewAccountWrites = false;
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
    data.auditAvailable = true;
    data.activity = (result.operations || []).map((record) => ({
      title: (record.action === 'allow_login' ? 'Restore sign-ins' : 'Pause sign-ins') + ' · ' + record.status,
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
    const [status, tone] = {
      passed: ['Validation passed', 'good'],
      unsuccessful: ['Validation unsuccessful', 'failed'],
      pending: ['Validation pending', 'warning'],
      'no-matching-run': ['No matching run', 'warning'],
      unavailable: ['Validation unavailable', 'warning']
    }[verification];
    element('releases-summary').textContent = 'Build ' + commit.slice(0, 8);
    data.rows.push({id: 'commit', title: 'Deployed Admin build', environment, status, tone, description: commit});
    const review = new URLSearchParams(location.search).get('review');
    if (review && data.role === 'Owner') {
      const candidate = data.release.approvalCandidates?.find(run => review === run.id + ':' + run.attempt);
      if (candidate) reviewValidation(candidate);
      else feedback('This preview validation attempt is unavailable or no longer eligible.');
    }
  } catch {
    element('releases-summary').textContent = 'Build identity unavailable';
  }
  renderQueue();
  if (location.hash === '#releases' || location.hash === '#siem') renderView();
}

async function loadIncidents() {
  try {
    data.incidents = await read('/api/admin/incidents');
    if (data.incidents.status === 'observed') {
      const count = data.incidents.events.length;
      element('incidents-summary').textContent = count + (count === 1 ? ' Access denial' : ' Access denials');
      if (count) data.rows.push({
        id: 'access-denials', title: 'Cloudflare Access denials', environment,
        status: 'Review', tone: 'warning', description: count + ' denied authentication attempts in the latest records.'
      });
    }
  } catch {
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
        link.href = event.url;
        text.append(link);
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

const titles = {overview: 'Operations overview', users: 'Users', releases: 'Releases', incidents: 'Incidents', siem: 'Security Events', audit: 'Audit Log'};
function renderView() {
  const key = location.hash.slice(1);
  const viewerRestricted = data.role === 'Viewer' && ['users', 'audit', 'incidents', 'siem'].includes(key);
  const view = !viewerRestricted && Object.hasOwn(titles, key) ? key : 'overview';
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
    if (sample) list.append(node('li', 'test-account@example.com · Sample account'));
    for (const account of data.accounts) {
      const row = node('li', (account.email || account.id) + ' · ' + (account.owner ? 'Protected owner' : accountState(account) ? 'Paused' : 'Sign-ins allowed'));
      if (!account.owner && account.email) {
        row.append(document.createTextNode(' '), button('Review account', () => selectItem(accountItem(account))));
      }
      list.append(row);
    }
    detail.append(list);
    if (!sample) {
      if (!data.accounts.length) detail.append(node('p', 'No users available from the current account page.'));
      if (data.page > 1) detail.append(button('Previous page', () => loadAccounts(data.page - 1)));
      if (data.nextPage) detail.append(button('Next page', () => loadAccounts(data.nextPage)));
    }
  }
  if (view === 'releases') {
    detail.append(node('p', sample ? 'AdigunControl build · Sample preview failure' : data.release?.commit || 'Deployed build identity unavailable.'));
    if (!sample && data.release?.commit) {
      detail.append(node('p', 'Checked ' + new Date(data.release.checkedAt).toLocaleString()));
      if (!data.release.runs.length) detail.append(node('p', data.release.verification === 'unavailable' ? 'GitHub validation is unavailable.' : 'No GitHub validation run matched this commit.'));
      const runs = node('ul');
      for (const run of data.release.runs) {
        const entry = node('li');
        const link = node('a', 'GitHub validation #' + run.id);
        link.href = run.url;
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
          link.href = run.url;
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
    if (sample) detail.append(node('p', 'No open sample incidents.'));
    else if (incident?.status === 'observed') {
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
      link.href = incident.source;
      detail.append(link);
    }
  }
  if (view === 'audit') {
    const list = node('ul', undefined, 'activity');
    list.append(...activityList(data.activity, true));
    detail.append(sample || data.auditAvailable ? list : node('p', 'The account audit feed is unavailable.'));
  }
  if (view === 'siem') renderSecurityEvents(detail);
}

environmentSelect.addEventListener('change', () => {
  if (sample) {
    feedback('Sample environment selected: ' + environmentSelect.value + '.');
    return;
  }
  location.assign('https://' + adminHosts[environmentSelect.value] + '/' + location.hash);
});
window.addEventListener('hashchange', renderView);
renderQueue();
renderView();
if (sample) {
  element('subtitle').textContent = 'Sample data';
  element('accounts-summary').textContent = '1 awaiting review';
  element('releases-summary').textContent = '1 preview failure';
  element('incidents-summary').textContent = 'No open incidents';
  showAccess('Access verified', 'Owner');
  renderReview(data.rows[0]);
} else {
  element('incidents-summary').textContent = 'Feed unavailable';
  try {
    const {session} = await read('/api/admin/security/session');
    if (!session?.email || !['Owner', 'Operator', 'Viewer'].includes(session.role)) throw new Error('Unverified session');
    data.role = session.role;
    if (data.role !== 'Owner') {
      for (const link of document.querySelectorAll('.ai-link, .command-room-link')) link.hidden = true;
    }
    if (data.role === 'Viewer') {
      for (const link of document.querySelectorAll('a[href="#users"], a[href="#audit"], a[href="#incidents"], a[href="#siem"]')) link.hidden = true;
      element('activity').previousElementSibling.hidden = true;
      element('activity').hidden = true;
    }
    renderView();
    data.signedIn = true;
    showAccess('Access verified', session.role);
    element('subtitle').textContent = 'Live records';
    if (session.expiresAt) {
      setTimeout(() => {
        data.signedIn = false;
        showAccess('Session expired');
        element('subtitle').textContent = 'Session expired. Reopen the console to sign in.';
        renderReview(null);
        if (element('confirmation').open && !submitting) element('confirmation').close();
      }, Math.max(0, Math.min(2147483647, Date.parse(session.expiresAt) - Date.now())));
    }
    await Promise.allSettled(data.role === 'Viewer' ? [loadRelease()] : [loadAccounts(), loadAudit(), loadRelease(), loadIncidents()]);
  } catch {
    showAccess('Access unverified');
    element('subtitle').textContent = 'Unable to verify the current session.';
    element('accounts-summary').textContent = 'Unavailable';
    element('releases-summary').textContent = 'Unavailable';
  }
}
