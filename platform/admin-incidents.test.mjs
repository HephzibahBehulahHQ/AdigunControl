import assert from 'node:assert/strict';
import test from 'node:test';
import {adminIncidents} from './admin-incidents.mjs';

const request = new Request('https://admin-preview.hephzibahbehulah.com/api/admin/incidents');
const verified = {identity: {email: 'owner@example.test'}};
const env = {
  ADIGUN_CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  ADIGUN_ACCESS_AUDIT_TOKEN: 'test-token',
  ADMIN_AI_LIMITER: {limit: async () => ({success: true})}
};

test('only returns denied events for the current Admin hostname with minimized data', async () => {
  const created = '2026-11-30T01:00:00Z';
  const response = await adminIncidents(request, env, verified, async (url, init) => {
    assert.equal(url.origin, 'https://api.cloudflare.com');
    assert.equal(url.searchParams.get('limit'), '100');
    assert.equal(init.redirect, 'manual');
    return Response.json({success: true, result: [
      {allowed: false, app_domain: 'admin-preview.hephzibahbehulah.com', created_at: created, ray_id: 'abcdef0123456789', ip_address: '192.0.2.1', user_email: 'test@example.com'},
      {allowed: false, app_domain: 'admin.hephzibahbehulah.com', created_at: created},
      {allowed: true, app_domain: 'admin-preview.hephzibahbehulah.com', created_at: created},
      {allowed: false, app_domain: 'admin-preview.hephzibahbehulah.com.other.test', created_at: created}
    ]});
  });
  const body = await response.json();
  assert.equal(body.status, 'observed');
  assert.deepEqual(body.events, [{createdAt: created, rayId: 'abcdef0123456789'}]);
});

test('distinguishes missing configuration from a failed upstream read', async () => {
  const disabled = await adminIncidents(request, {}, verified, () => assert.fail('Unconfigured feed must never call Cloudflare'));
  assert.equal((await disabled.json()).status, 'not-configured');
  const failed = await adminIncidents(request, env, verified, async () => new Response(null, {status: 403}));
  assert.equal((await failed.json()).status, 'unavailable');
});
