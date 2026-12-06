// Pure contracts for product-specific connectors. No provider URLs, tokens or writes.
// A connector is available only after its deployed native integration is verified.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PRODUCT = /^[a-z][a-z0-9-]{1,63}$/;
const ROLES = new Set(['Owner', 'Operator']);
const OWNER_EMAILS = new Set(['isaacadigunoluwole@gmail.com', 'adminhephzibahbehulah@gmail.com']);
export const PRODUCT_ACCOUNT_ACTIONS = Object.freeze({
  pause_login_24h: Object.freeze({capability: 'pauseLogin', prefix: 'PAUSE LOGIN'}),
  allow_login: Object.freeze({capability: 'pauseLogin', prefix: 'ALLOW LOGIN'}),
  sign_out_session: Object.freeze({capability: 'signOutSession', prefix: 'SIGN OUT SESSION'}),
  sign_out_all_sessions: Object.freeze({capability: 'signOutAllSessions', prefix: 'SIGN OUT ALL SESSIONS'})
});
function fault(code, status = 400) { const error = new Error(code); error.code = code; error.status = status; throw error; }
export function productConnectorCapabilities(connector) {
  const valid = connector && PRODUCT.test(connector.product || '') && typeof connector.label === 'string' && connector.label.trim() && connector.label.length <= 120;
  const verified = Boolean(valid && connector.verified === true && connector.configured === true &&
    ['product-membership', 'dedicated-auth-project'].includes(connector.scope));
  // Shared Auth user/session deletion is explicitly not a product-specific adapter.
  const capabilities = Object.fromEntries(['listAccounts','listSessions','pauseLogin','signOutSession','signOutAllSessions']
    .map(name => [name, verified && connector.capabilities?.[name] === true]));
  return {product: valid ? connector.product : null, label: valid ? connector.label.trim() : 'Unavailable account connector',
    status: verified ? 'verified' : 'unavailable', scope: verified ? connector.scope : null, capabilities,
    sessionCoverage: verified ? 'Recorded product sessions; row presence alone does not establish current activity.' : 'Native product account/session integration is not verified.',
    accessTokenCoverage: verified && connector.enforcesSessionOnSensitiveRequests === true
      ? 'Sensitive product requests check session membership; independent bearer-token consumers may retain access until token expiry.'
      : 'Previously issued access tokens or independent product cookies may remain usable until expiry.'};
}
export function productActionConfirmation(action, email, product, sessionId) {
  if (!Object.hasOwn(PRODUCT_ACCOUNT_ACTIONS, action) || typeof email !== 'string' || !email || !PRODUCT.test(product || '')) fault('INVALID_ACCOUNT_ACTION');
  if (action === 'sign_out_session' && !UUID.test(sessionId || '')) fault('SESSION_REQUIRED');
  return PRODUCT_ACCOUNT_ACTIONS[action].prefix + ' ' + email + ' ON ' + product + (action === 'sign_out_session' ? ' SESSION ' + sessionId.toLowerCase() : '');
}
export function validateProductAccountAction({body, actor, connector, account, sessions = [], priorOperation = null}) {
  if (!ROLES.has(actor?.role) || typeof actor.email !== 'string' || !actor.email.trim()) fault('ACCOUNT_OPERATOR_REQUIRED',403);
  const coverage = productConnectorCapabilities(connector);
  if (coverage.status !== 'verified') fault('PRODUCT_CONNECTOR_UNAVAILABLE',503);
  if (!body || body.product !== coverage.product || !Object.hasOwn(PRODUCT_ACCOUNT_ACTIONS,body.action) || !UUID.test(body.user_id || '') || !UUID.test(body.request_id || '')) fault('INVALID_ACCOUNT_ACTION');
  if (!coverage.capabilities[PRODUCT_ACCOUNT_ACTIONS[body.action].capability]) fault('PRODUCT_ACTION_UNAVAILABLE',409);
  if (!account || typeof account.id !== 'string' || account.id.toLowerCase() !== body.user_id.toLowerCase() || account.product !== coverage.product || account.verifiedMembership !== true || typeof account.email !== 'string' || !account.email.trim()) fault('PRODUCT_MEMBERSHIP_UNCONFIRMED',403);
  if (account.owner === true || OWNER_EMAILS.has(account.email.trim().toLowerCase())) fault('OWNER_ACCOUNT_PROTECTED',403);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 10 || reason.length > 500) fault('AUDIT_REASON_REQUIRED');
  if (body.confirmation !== productActionConfirmation(body.action,account.email.trim(),coverage.product,body.session_id)) fault('EXACT_PRODUCT_ACCOUNT_CONFIRMATION_REQUIRED');
  let sessionId = null;
  if (body.action === 'sign_out_session') {
    if (!UUID.test(body.session_id || '')) fault('SESSION_REQUIRED');
    sessionId = body.session_id.toLowerCase();
  } else if (body.session_id !== undefined && body.session_id !== null) fault('UNEXPECTED_SESSION_TARGET');
  const operation = Object.freeze({product:coverage.product, actor_email:actor.email.trim().toLowerCase(), target_user_id:body.user_id.toLowerCase(),
    target_session_id:sessionId, action:body.action, reason, request_id:body.request_id.toLowerCase()});
  if (priorOperation !== null) {
    if (!sameProductOperation(priorOperation, operation) || priorOperation.status !== 'succeeded') fault('OPERATION_CONFLICT_OR_UNCONFIRMED',409);
    return operation;
  }
  if (sessionId) {
    const matching = sessions.filter(session => typeof session?.id === 'string' && typeof session.user_id === 'string' && session.id.toLowerCase() === sessionId &&
      session.user_id.toLowerCase() === body.user_id.toLowerCase() && session.product === coverage.product);
    if (matching.length !== 1) fault('PRODUCT_SESSION_MEMBERSHIP_UNCONFIRMED',409);
  }
  return operation;
}
export function productSessionRecord(record, {product,userId}) {
  if (!PRODUCT.test(product || '') || !UUID.test(userId || '') || !record || !UUID.test(record.id || '') || typeof record.user_id !== 'string' || record.user_id.toLowerCase() !== userId.toLowerCase() || record.product !== product) return null;
  const date = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) ? value : null;
  return {id:record.id.toLowerCase(),user_id:userId.toLowerCase(),product,created_at:date(record.created_at),
    refreshed_at:date(record.refreshed_at),expires_at:date(record.expires_at),status:'recorded'};
}
export function sameProductOperation(previous, operation) {
  return Boolean(previous && ['product','actor_email','target_user_id','target_session_id','action','reason','request_id']
    .every(field => (previous[field] ?? null) === (operation[field] ?? null)));
}
