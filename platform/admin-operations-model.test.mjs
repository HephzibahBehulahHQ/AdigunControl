import assert from 'node:assert/strict';
import test from 'node:test';
import {permittedView, incidentSummary, validationSummary, repositoryRecord, catalogueProduct, filterCatalogueProducts, replaceQueue, safeEvidenceUrl, requireSession, readAdminJson} from '../apps/admin/_hb/operations/operations-model.js';

test('operations permissions never derive an Owner role from the URL or brand scope', () => {
  for (const role of [undefined, 'Viewer', 'Operator']) {
    for (const key of ['assets', 'products', 'connections', 'content']) assert.equal(permittedView(key, role), 'overview');
  }
  for (const key of ['assets', 'products', 'connections', 'content']) assert.equal(permittedView(key, 'Owner'), key);
  assert.equal(permittedView('users', 'Viewer'), 'overview');
  assert.equal(permittedView('users', 'Operator'), 'users');
  assert.equal(permittedView('releases', 'Viewer'), 'releases');
  assert.equal(permittedView('__proto__', 'Owner'), 'overview');
});
test('unconnected and unavailable feeds are never rendered as zero attacks', () => {
  assert.equal(incidentSummary({status: 'not-configured', events: []}), 'Not connected');
  assert.equal(incidentSummary({status: 'unavailable', events: []}), 'Feed unavailable');
  assert.equal(incidentSummary(null), 'Feed unavailable');
  assert.equal(incidentSummary({status: 'observed', events: []}), '0 denials in returned records');
  assert.equal(incidentSummary({status: 'observed', events: [{}]}), '1 denial in returned records');
  assert.deepEqual(validationSummary('new-unrecognised-state'), ['Validation state unknown', 'warning']);
});
test('repository links are derived only from valid names and fixed organisation', () => {
  assert.equal(repositoryRecord({name: '../../admin'}), null);
  assert.equal(repositoryRecord({name: 'evil\nscript'}), null);
  assert.deepEqual(repositoryRecord({name: 'AdigunControl', url: 'javascript:alert(1)', visibility: 'Public', createdAt: 'invalid'}), {
    name: 'AdigunControl', url: 'https://github.com/HephzibahBehulahHQ/AdigunControl', visibility: 'Public', createdAt: null
  });
});
test('evidence URLs cannot execute scripts, leak credentials or lead to unrelated origins', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,test', 'https://evil.example/x', 'https://github.com.evil.example/x', 'https://secret@github.com/x']) assert.equal(safeEvidenceUrl(url), null);
  assert.equal(safeEvidenceUrl('https://github.com/HephzibahBehulahHQ/AdigunControl'), 'https://github.com/HephzibahBehulahHQ/AdigunControl');
  assert.equal(safeEvidenceUrl('#audit', {internal: true}), '#audit');
});
test('refreshing an evidence row replaces it rather than inflating review totals', () => {
  const rows = [{id: 'commit', status: 'pending'}, {id: 'account', status: 'paused'}];
  assert.deepEqual(replaceQueue(rows, {id: 'commit', status: 'passed'}), [{id: 'account', status: 'paused'}, {id: 'commit', status: 'passed'}]);
});
test('session verification rejects missing, unknown or expired identity evidence', () => {
  for (const session of [null, {}, {email: 'x', role: 'Admin'}, {email: 'x', role: 'Owner', expiresAt: 'invalid'}, {email: 'x', role: 'Owner', expiresAt: '2020-01-01'}]) assert.throws(() => requireSession(session, Date.parse('2026-01-01')));
  assert.equal(requireSession({email: 'owner@example.test', role: 'Owner', expiresAt: '2027-01-01'}, Date.parse('2026-01-01')).role, 'Owner');
});
test('private evidence request is same-origin, uncached and refuses HTML login pages', async () => {
  await assert.rejects(readAdminJson('/api/admin/security/session', {}, async (path, options) => {
    assert.equal(path, '/api/admin/security/session');
    assert.equal(options.credentials, 'same-origin'); assert.equal(options.cache, 'no-store'); assert.equal(options.redirect, 'error');
    return new Response('<html>login</html>', {headers: {'content-type': 'text/html'}});
  }), /Expected private JSON/);
  for (const status of [401, 403]) await assert.rejects(readAdminJson('/api/admin/security', {}, async () => new Response('{}', {status, headers: {'content-type': 'application/json'}})), error => error.status === status);
  await assert.rejects(readAdminJson('/api/admin/security', {}, async () => Response.json({error: 'provider detail must not leak'}, {status: 429})), /Refresh limit/);
  await assert.rejects(readAdminJson('https://evil.example', {}, async () => assert.fail('Unexpected provider request')), /Invalid administrator endpoint/);
  assert.deepEqual(await readAdminJson('/api/admin/releases', {}, async () => Response.json({commit: null})), {commit: null});
});

test('catalogue products retain source brands and reject privileged or unrelated destinations', () => {
  const valid = {name: 'Synthetic Circuit Lab', description: 'Public learning description', division: 'Elektroniker', url: 'https://adigunsynthetic.hephzibahbehulah.com/'};
  assert.deepEqual(catalogueProduct(valid), valid);
  for (const url of ['https://admin.hephzibahbehulah.com/', 'https://admin-preview.hephzibahbehulah.com/', 'https://evil.example/', 'https://adigunsynthetic.hephzibahbehulah.com/admin', 'javascript:alert(1)', 'https://adigunsynthetic.hephzibahbehulah.com/?token=value']) assert.equal(catalogueProduct({...valid, url}), null);
  assert.equal(catalogueProduct({...valid, name: ''}), null);
  assert.equal(catalogueProduct({...valid, description: undefined}), null);
  const other = catalogueProduct({...valid, name: 'Synthetic Study', division: 'Evangelist'});
  const utility = catalogueProduct({...valid, name: 'Synthetic Utility', division: 'Company-wide utility'});
  assert.deepEqual(filterCatalogueProducts([valid, other, utility], 'Elektroniker'), [valid]);
  assert.deepEqual(filterCatalogueProducts([valid, other, utility], 'Evangelist', 'study'), [other]);
  assert.equal(filterCatalogueProducts([valid, other, utility], 'AI').length, 0);
  assert.equal(filterCatalogueProducts([valid, other, utility], 'all').length, 3);
  assert.deepEqual(filterCatalogueProducts([valid, other, utility], 'all', 'utility'), [utility]);
});
