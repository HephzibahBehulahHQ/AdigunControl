import {eligiblePreviewValidation, isApprovalRehearsal, previewValidationBranch} from './admin-approvals.mjs';

const repository = 'HephzibahBehulahHQ/AdigunControl';
const github = 'https://api.github.com/repos/' + repository;
const commitPattern = /^[a-f0-9]{40}$/i;
const reply = (body, status = 200) => Response.json(body, {status, headers: {'cache-control': 'private, no-store'}});

export async function adminReleases(request, env, verified, fetcher = fetch) {
  if (!verified?.identity?.email) return reply({error: 'Owner sign-in required'}, 401);
  if (request.method !== 'GET') return reply({error: 'Read-only endpoint'}, 405);
  if (!env.ADMIN_AI_LIMITER?.limit) return reply({error: 'Release monitoring is unavailable'}, 503);
  if (!(await env.ADMIN_AI_LIMITER.limit({key: 'admin-releases:' + verified.identity.email})).success) {
    return reply({error: 'Please wait before refreshing'}, 429);
  }

  const checkedAt = new Date().toISOString();
  let commit = null;
  try {
    const response = await env.ASSETS.fetch(new Request(new URL('/_hb/status-build.json', request.url)));
    if (!response.ok) throw new Error('Missing build manifest');
    const {commitHash} = await response.json();
    if (commitPattern.test(commitHash ?? '')) commit = commitHash.toLowerCase();
  } catch {
    // Continue with an explicit missing build identity.
  }
  const result = {commit, checkedAt, verification: commit ? 'unavailable' : 'missing-build', runs: []};
  if (!commit) return reply(result);

  const list = async params => {
    const url = new URL(github + '/actions/workflows/admin-validation.yml/runs');
    url.search = new URLSearchParams(params);
    const headers = {'accept': 'application/vnd.github+json', 'user-agent': 'AdigunControl'};
    if (env.GITHUB_TOKEN) headers.authorization = 'Bearer ' + env.GITHUB_TOKEN;
    let response = await fetcher(url, {headers, redirect: 'manual', signal: AbortSignal.timeout(8000)});
    if ([401, 403, 404].includes(response.status) && headers.authorization) {
      delete headers.authorization;
      response = await fetcher(url, {headers, redirect: 'manual', signal: AbortSignal.timeout(8000)});
    }
    if (!response.ok) throw new Error('GitHub workflow runs unavailable');
    const {workflow_runs: runs} = await response.json();
    if (!Array.isArray(runs)) throw new Error('Unexpected GitHub workflow response');
    return runs;
  };
  const describe = run => ({
    id: run.id, status: run.status, conclusion: run.conclusion, createdAt: run.created_at,
    attempt: run.run_attempt, commit: run.head_sha, rehearsal: isApprovalRehearsal(run),
    url: 'https://github.com/' + repository + '/actions/runs/' + run.id
  });
  const candidates = new URL(request.url).hostname === 'admin-preview.hephzibahbehulah.com' && verified.identity.role === 'Owner'
    ? list({branch: previewValidationBranch, status: 'failure', per_page: '10'})
        .then(runs => { result.approvalCandidates = runs.filter(eligiblePreviewValidation).map(describe); })
        .catch(() => { result.approvalCandidates = null; })
    : null;
  try {
    const runs = await list({head_sha: commit, per_page: '20'});
    result.runs = runs.filter(run => typeof run?.head_sha === 'string' && run.head_sha.toLowerCase() === commit &&
      Number.isSafeInteger(run.id) && run.id > 0 && !isApprovalRehearsal(run)).map(describe);
    const latest = result.runs[0];
    result.verification = !latest ? 'no-matching-run'
      : latest.status !== 'completed' ? 'pending'
      : latest.conclusion === 'success' ? 'passed' : 'unsuccessful';
  } catch {
    // Report unavailable evidence without exposing credentials or upstream errors.
  }
  await candidates;
  return reply(result);
}

export async function draftValidationRerun(request, env, identity, task, fetcher = fetch) {
  const match = /^draft (?:a )?rerun (?:for )?(?:preview )?validation run #?(\d+)\.?$/i.exec(task);
  if (!match) return null;
  const runId = Number(match[1]);
  const url = new URL(request.url);
  if (url.hostname !== 'admin-preview.hephzibahbehulah.com' || !Number.isSafeInteger(runId) || runId < 1) {
    return {answer: 'Drafts are available for eligible preview validation runs.'};
  }
  url.pathname = '/api/admin/releases';
  const response = await adminReleases(new Request(url), env, {identity: {...identity, role: 'Owner'}}, fetcher);
  const result = await response.json();
  const run = result.approvalCandidates?.find(candidate => candidate.id === runId);
  if (!run) return {answer: 'I could not verify that run as an eligible failed preview validation.'};
  return {
    answer: 'I prepared a draft for the owner to review in Operations Overview.',
    plan: {
      mode: 'plan-then-approve',
      approvalRequired: true,
      actions: [{
        id: 'rerun_failed_validation', status: 'approval-required', title: 'Rerun failed Admin validation jobs',
        environment: 'Preview', runId: run.id, attempt: run.attempt, commit: run.commit,
        description: 'Rerun failed jobs for GitHub run #' + run.id + ', attempt ' + run.attempt + ', commit ' + run.commit + '.',
        reviewPath: '/?review=' + run.id + ':' + run.attempt + '#releases'
      }]
    }
  };
}
