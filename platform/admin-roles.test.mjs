import assert from 'node:assert/strict';
import test from 'node:test';
import {createPlatform} from './router.mjs';
import {createAccountService} from './admin-accounts-core.mjs';

const origin = 'https://admin-preview.hephzibahbehulah.com';

test('Viewer can open the console and session but cannot reach private account or legacy tools', async () => {
  const platform = createPlatform({
    verifyAdmin: async () => ({ok: true, identity: {email: 'viewer@example.test', role: 'Viewer'}}),
    legacy: {fetch: () => assert.fail('Legacy tools must stay owner-only')},
    accountAdmin: () => assert.fail('Viewer reached the account provider')
  });
  const env = {ASSETS: {fetch: async () => new Response('Operations overview')}};
  assert.equal((await platform.fetch(new Request(origin + '/_hb/operations/index.html'), env)).status, 200);
  const session = await platform.fetch(new Request(origin + '/api/admin/security/session'), env);
  assert.equal((await session.json()).session.role, 'Viewer');
  for (const path of ['/admin/', '/api/admin/accounts', '/api/admin/incidents', '/api/admin/security', '/api/admin/agent']) {
    assert.equal((await platform.fetch(new Request(origin + path), env)).status, 403);
  }
});

test('Operator can reach account operations with same-origin confirmation and is denied legacy AI', async () => {
  let calls = 0;
  const platform = createPlatform({
    verifyAdmin: async () => ({ok: true, identity: {email: 'operator@example.test', role: 'Operator'}}),
    accountAdmin: async () => { calls++; return new Response(null, {status: 204}); }
  });
  assert.equal((await platform.fetch(new Request(origin + '/api/admin/accounts', {method: 'POST', headers: {origin}}), {})).status, 204);
  assert.equal((await platform.fetch(new Request(origin + '/api/admin/accounts', {method: 'POST'}), {})).status, 403);
  assert.equal((await platform.fetch(new Request(origin + '/api/admin/agent', {method: 'POST', headers: {origin}}), {})).status, 403);
  assert.equal(calls, 1);
});

test('direct Supabase gateway denies Viewer access before reading service credentials', async () => {
  const service = createAccountService({
    readEnv: () => assert.fail('Viewer was allowed to access provider configuration'),
    verify: async () => ({ok: true, identity: {email: 'viewer@example.test', role: 'Viewer'}})
  });
  assert.equal((await service(new Request('https://function.example.test/'))).status, 403);
});
