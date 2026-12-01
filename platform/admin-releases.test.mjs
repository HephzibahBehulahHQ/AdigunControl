import assert from 'node:assert/strict';
import test from 'node:test';
import {adminReleases, draftValidationRerun} from './admin-releases.mjs';
import {createPlatform} from './router.mjs';

const commit = 'a'.repeat(40);
const request = new Request('https://admin-preview.hephzibahbehulah.com/api/admin/releases');
const verified = {ok: true, identity: {email: 'owner@example.test'}};
const env = {
  ADMIN_AI_LIMITER: {limit: async () => ({success: true})},
  ASSETS: {fetch: async () => Response.json({commitHash: commit})}
};

test('release evidence uses only runs for the deployed commit', async () => {
  const response = await adminReleases(request, env, verified, async (url) => {
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(url.searchParams.get('head_sha'), commit);
    return Response.json({workflow_runs: [
      {id: 5, head_sha: commit, status: 'completed', conclusion: 'failure', event: 'workflow_dispatch', display_title: 'AdigunControl approval rehearsal'},
      {id: 4, head_sha: 'b'.repeat(40), status: 'completed', conclusion: 'success'},
      {id: 3, head_sha: commit, status: 'completed', conclusion: 'failure'}
    ]});
  });
  const result = await response.json();
  assert.equal(result.commit, commit);
  assert.equal(result.verification, 'unsuccessful');
  assert.deepEqual(result.runs.map(row => row.id), [3]);
});

test('missing runs and upstream failures stay distinguishable', async () => {
  for (const [upstream, expected] of [
    [Response.json({workflow_runs: []}), 'no-matching-run'],
    [new Response(null, {status: 503}), 'unavailable']
  ]) {
    const response = await adminReleases(request, env, verified, async () => upstream);
    assert.equal((await response.json()).verification, expected);
  }
});

test('release endpoint remains behind Cloudflare Access', async () => {
  const platform = createPlatform({verifyAdmin: async () => ({ok: false})});
  assert.equal((await platform.fetch(request, {})).status, 401);
  assert.equal((await platform.fetch(new Request('https://hephzibahbehulah.com/api/admin/releases'), {})).status, 404);
});

test('AI draft links an eligible failed attempt to review using read-only evidence', async () => {
  const result = await draftValidationRerun(request, env, verified.identity, 'Draft a rerun for preview validation run #42', async (url, options) => {
    assert.equal(options.method, undefined);
    if (url.searchParams.has('head_sha')) return Response.json({workflow_runs: []});
    return Response.json({workflow_runs: [{
      id: 42, run_attempt: 2, head_sha: commit, path: '.github/workflows/admin-validation.yml',
      head_repository: {full_name: 'HephzibahBehulahHQ/AdigunControl'},
      event: 'push', head_branch: 'codex/adiguncontrol-release-evidence', status: 'completed', conclusion: 'failure'
    }]});
  });
  assert.equal(result.plan.approvalRequired, true);
  assert.equal(result.plan.actions[0].reviewPath, '/?review=42:2#releases');
  assert.equal(result.plan.actions[0].commit, commit);
});
