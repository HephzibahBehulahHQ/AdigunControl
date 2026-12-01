import assert from 'node:assert/strict';
import test from 'node:test';
import {adminApprovals, eligiblePreviewValidation, executeApproval} from './admin-approvals.mjs';

const preview = 'https://admin-preview.hephzibahbehulah.com';
const request = {decision: 'approve', runId: 42, attempt: 1, commit: 'a'.repeat(40), actor: 'owner@example.test'};
const run = {
  id: 42, run_attempt: 1, head_sha: request.commit, path: '.github/workflows/admin-validation.yml',
  head_repository: {full_name: 'HephzibahBehulahHQ/AdigunControl'}, event: 'push', head_branch: 'codex/adiguncontrol-release-evidence',
  status: 'completed', conclusion: 'failure'
};
function memory() {
  const entries = new Map();
  const store = {get: async key => entries.get(key), put: async (key, value) => {entries.set(key, value);}};
  let pending = Promise.resolve();
  store.transaction = callback => {
    const result = pending.then(() => callback(store));
    pending = result.catch(() => {});
    return result;
  };
  return store;
}

test('only the named manual rehearsal on the preview branch is eligible', () => {
  const manual = {...run, event: 'workflow_dispatch', display_title: 'AdigunControl approval rehearsal'};
  assert.equal(eligiblePreviewValidation(manual), true);
  assert.equal(eligiblePreviewValidation({...manual, display_title: 'Ordinary manual validation'}), false);
  assert.equal(eligiblePreviewValidation({...manual, head_branch: 'main'}), false);
});

test('concurrent approval dispatches only once and an observed next attempt verifies it', async () => {
  const store = memory();
  let posts = 0;
  let attempt = 1;
  const fetcher = async (url, options) => {
    if (options.method === 'GET') return Response.json({...run, run_attempt: attempt});
    assert.match(url, /\/actions\/runs\/42\/rerun-failed-jobs$/);
    assert.equal((await store.get('decision')).status, 'dispatching');
    posts++;
    return new Response(null, {status: 201});
  };
  await Promise.all([executeApproval(store, 'test', request, fetcher), executeApproval(store, 'test', request, fetcher)]);
  assert.equal(posts, 1);
  assert.equal((await store.get('decision')).status, 'submitted');
  attempt = 2;
  const observed = await executeApproval(store, 'test', {...request, decision: 'status'}, fetcher);
  assert.equal((await observed.json()).status, 'verified');
});

test('a stale or mismatched run cannot dispatch and a rejection remains recorded', async () => {
  const store = memory();
  const fetcher = value => async (_url, options) => {
    assert.equal(options.method, 'GET');
    return Response.json(value);
  };
  const stale = await executeApproval(store, 'test', request, fetcher({...run, run_attempt: 2}));
  assert.equal(stale.status, 409);
  const rejected = await executeApproval(store, 'test', {...request, decision: 'reject'}, fetcher(run));
  assert.equal((await rejected.json()).status, 'rejected');
  assert.equal((await (await executeApproval(store, 'test', request, () => assert.fail())).json()).status, 'rejected');
});

test('approval requires Owner, preview, same origin and exact confirmation', async () => {
  const endpoint = '/api/admin/approvals';
  const body = {...request, action: 'rerun_failed_validation', confirmation: 'RERUN 42 ATTEMPT 1'};
  const send = (origin, payload = body, headerOrigin = origin) => new Request(origin + endpoint, {
    method: 'POST', headers: {origin: headerOrigin}, body: JSON.stringify(payload)
  });
  const identity = {identity: {email: request.actor, role: 'Owner'}};
  const env = {
    ADIGUN_GITHUB_APPROVAL_TOKEN: 'test',
    ADMIN_AI_LIMITER: {limit: async () => ({success: true})},
    ADMIN_APPROVALS: {getByName: () => assert.fail('Rejected request reached the ledger')}
  };
  assert.equal((await adminApprovals(send(preview), env, {identity: {role: 'Operator'}})).status, 403);
  assert.equal((await adminApprovals(send('https://admin.hephzibahbehulah.com'), env, identity)).status, 404);
  assert.equal((await adminApprovals(send(preview, body, 'https://other.test'), env, identity)).status, 403);
  assert.equal((await adminApprovals(send(preview, {...body, confirmation: 'RERUN 41 ATTEMPT 1'}), env, identity)).status, 400);
});
