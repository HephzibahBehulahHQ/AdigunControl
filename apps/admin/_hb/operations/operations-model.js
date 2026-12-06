// Pure presentation contracts. Provider data is evidence, not an administrative capability.
export const ADMIN_VIEWS = Object.freeze({
  overview: 'Operations overview', assets: 'Assets & reconnaissance', products: 'Products & repositories',
  users: 'Users & access', releases: 'Release evidence', incidents: 'Access denials',
  siem: 'Protection & security events', audit: 'Account action audit',
  connections: 'Connections & coverage', content: 'Content & catalogue'
});
export const OWNER_VIEWS = new Set(['assets', 'products', 'connections', 'content']);
export const OPERATOR_VIEWS = new Set(['users', 'incidents', 'siem', 'audit']);
export function permittedView(key, role) {
  if (!Object.hasOwn(ADMIN_VIEWS, key)) return 'overview';
  if (OWNER_VIEWS.has(key) && role !== 'Owner') return 'overview';
  if (OPERATOR_VIEWS.has(key) && !['Owner', 'Operator'].includes(role)) return 'overview';
  return key;
}
// Navigation is presentation only; server authorization remains authoritative.
export const ADMIN_NAV_GROUPS = Object.freeze([
  ['Overview', [['overview', 'Overview']]],
  ['Products & Releases', [['products', 'Products & repositories'], ['releases', 'Release evidence']]],
  ['People & Access', [['users', 'Users & access']]],
  ['Security & Protection', [['assets', 'Passive asset checks'], ['siem', 'Observed security events'], ['incidents', 'Access denials']]],
  ['Content & Publishing', [['content', 'Content & catalogue review']]],
  ['Administration', [['audit', 'Account action audit'], ['connections', 'Connections & coverage']]]
].map(([label, items]) => Object.freeze({label, items: Object.freeze(items.map(([view, label]) => Object.freeze({view, label, href: '/#' + view})))})));
export function navigationForRole(role) {
  if (!['Owner', 'Operator', 'Viewer'].includes(role)) return [];
  return ADMIN_NAV_GROUPS.map(group => ({...group, items: group.items.filter(item => permittedView(item.view, role) === item.view)}))
    .filter(group => group.items.length);
}
export function incidentSummary(incident) {
  if (incident?.status !== 'observed') return incident?.status === 'not-configured' ? 'Not connected' : 'Feed unavailable';
  const count = Array.isArray(incident.events) ? incident.events.length : 0;
  return `${count} denial${count === 1 ? '' : 's'} in returned records`;
}
export function validationSummary(verification) {
  return ({passed: ['Validation passed', 'good'], unsuccessful: ['Validation unsuccessful', 'failed'],
    pending: ['Validation pending', 'warning'], 'no-matching-run': ['No matching validation', 'warning'],
    unavailable: ['Validation unavailable', 'warning'], 'missing-build': ['Build identity missing', 'warning']})[verification]
    || ['Validation state unknown', 'warning'];
}
export function repositoryRecord(record) {
  const name = record?.name;
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9_.-]{0,99}$/i.test(name) || name.includes('..')) return null;
  return {name, url: 'https://github.com/HephzibahBehulahHQ/' + encodeURIComponent(name),
    visibility: ['Public', 'Private'].includes(record.visibility) ? record.visibility : 'Unknown',
    createdAt: Number.isFinite(Date.parse(record.createdAt)) ? record.createdAt : null};
}
export function catalogueProduct(record) {
  const fields = ['name', 'description', 'division'];
  if (!record || fields.some(key => typeof record[key] !== 'string' || !record[key].trim() || record[key].length > (key === 'description' ? 2000 : 160))) return null;
  const href = safeEvidenceUrl(record.url);
  if (!href) return null;
  const url = new URL(href);
  if (!/^[a-z0-9-]+\.hephzibahbehulah\.com$/.test(url.hostname) || /^(?:admin|admin-preview)\./.test(url.hostname) || url.pathname !== '/' || url.search || url.hash) return null;
  return {name: record.name.trim(), description: record.description.trim(), division: record.division.trim(), url: href};
}
export function filterCatalogueProducts(products, brand = 'all', query = '') {
  const search = String(query).trim().toLocaleLowerCase();
  return products.filter(product => (brand === 'all' || product.division === brand) &&
    (!search || [product.name, product.description, product.division].some(value => value.toLocaleLowerCase().includes(search))));
}
export function replaceQueue(rows, item) {
  return [...rows.filter(row => row.id !== item.id), item];
}
export function safeEvidenceUrl(value, {internal = false} = {}) {
  if (typeof value !== 'string') return null;
  if (internal && /^#[a-z0-9-]+$/i.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (!['github.com', 'one.dash.cloudflare.com', 'dash.cloudflare.com', 'hephzibahbehulah.com'].includes(url.hostname) &&
        !/^[a-z0-9-]+\.hephzibahbehulah\.com$/.test(url.hostname)) return null;
    return url.href;
  } catch { return null; }
}
export function requireSession(session, now = Date.now()) {
  if (!session?.email || !['Owner', 'Operator', 'Viewer'].includes(session.role)) throw new Error('Unverified administrator session');
  if (session.expiresAt !== null && session.expiresAt !== undefined &&
      (!Number.isFinite(Date.parse(session.expiresAt)) || Date.parse(session.expiresAt) <= now)) throw new Error('Administrator session expired');
  return session;
}
export async function readAdminJson(path, options = {}, fetcher = fetch) {
  if (!path.startsWith('/api/admin/') || path.startsWith('//') || path.includes('\\')) throw new Error('Invalid administrator endpoint');
  const response = await fetcher(path, {cache: 'no-store', credentials: 'same-origin', redirect: 'error',
    signal: AbortSignal.timeout(45000), ...options});
  if ([401, 403].includes(response.status)) {
    const error = new Error(response.status === 401 ? 'Administrator session unavailable. Sign in again.' : 'Your role cannot access this source.');
    error.status = response.status;
    throw error;
  }
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('Expected private JSON evidence. Recheck your administrator session.');
  const payload = await response.json();
  if (!response.ok) {
    const error = new Error(response.status === 429 ? 'Refresh limit reached. Wait before trying again.' : 'Private source unavailable (HTTP ' + response.status + ').');
    error.status = response.status;
    throw error;
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Invalid private evidence response');
  return payload;
}
