import assert from 'node:assert/strict';
import test from 'node:test';
import {createPlatform, resolveRoute} from './router.mjs';
const origin = 'https://admin.hephzibahbehulah.com';
const assets = ['/_hb/admin-shell.js', '/_hb/admin-shell.css', '/_hb/operations/operations-model.js'];
test('shared shell dependencies retain private host and verified-session boundaries', async () => {
  let reads = 0;
  const env = {ASSETS: {fetch: async () => { reads++; return new Response('asset'); }}};
  for (const role of ['Owner', 'Operator', 'Viewer']) {
    const platform = createPlatform({verifyAdmin: async () => ({ok: true, identity: {email: role + '@example.test', role}})});
    for (const path of assets) assert.equal((await platform.fetch(new Request(origin + path), env)).status, 200);
    if (role !== 'Owner') for (const path of ['/admin/tools/', '/admin/cyber-os/', '/api/admin/repositories', '/api/admin/security']) assert.equal((await platform.fetch(new Request(origin + path), env)).status, 403);
  }
  assert.equal(reads, 9);
  const unauthenticated = createPlatform({verifyAdmin: async () => ({ok: false})});
  for (const path of assets) assert.equal((await unauthenticated.fetch(new Request(origin + path), env)).status, 401);
  assert.equal(reads, 9);
  for (const host of ['hephzibahbehulah.com', 'cyber.hephzibahbehulah.com', 'engineering.hephzibahbehulah.com']) for (const path of assets) assert.equal(resolveRoute(new URL('https://' + host + path)).status, 404);
});
