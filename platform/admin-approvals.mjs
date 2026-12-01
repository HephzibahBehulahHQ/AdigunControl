const repo = 'HephzibahBehulahHQ/AdigunControl';
const api = 'https://api.github.com/repos/' + repo + '/actions/runs/';
const preview = 'admin-preview.hephzibahbehulah.com';
const workflow = '.github/workflows/admin-validation.yml';
export const previewValidationBranch = 'codex/adiguncontrol-release-evidence';
const rehearsalTitle = 'AdigunControl approval rehearsal';
export const isApprovalRehearsal = run => run?.event === 'workflow_dispatch' && run.display_title === rehearsalTitle;
const reply = (data, status = 200) => Response.json(data, {status, headers: {'cache-control': 'private, no-store'}});
const validNumber = value => Number.isSafeInteger(value) && value > 0;
const matches = (run, request) => !!run && run.id === request.runId &&
  run.head_sha === request.commit && run.path === workflow && run.head_repository?.full_name === repo &&
  run.head_branch === previewValidationBranch &&
  (run.event === 'push' || isApprovalRehearsal(run));

export const eligiblePreviewValidation = run =>
  matches(run, {runId: run?.id, commit: run?.head_sha}) &&
  validNumber(run.id) && validNumber(run.run_attempt) && /^[a-f0-9]{40}$/.test(run.head_sha ?? '') &&
  run.status === 'completed' && run.conclusion === 'failure';

export async function adminApprovals(request, env, verified) {
  const url = new URL(request.url);
  if (url.hostname !== preview) return reply({error: 'Preview approval endpoint only'}, 404);
  if (verified?.identity?.role !== 'Owner' || !verified.identity.email) return reply({error: 'Owner approval required'}, 403);
  if (request.method !== 'POST') return reply({error: 'Method not allowed'}, 405);
  if (request.headers.get('origin') !== url.origin) return reply({error: 'Same-origin approval required'}, 403);
  if (!env.ADMIN_APPROVALS || !env.ADIGUN_GITHUB_APPROVAL_TOKEN || !env.ADMIN_AI_LIMITER?.limit) {
    return reply({error: 'Preview approval executor is not configured'}, 503);
  }
  if (!(await env.ADMIN_AI_LIMITER.limit({key: 'admin-approval:' + verified.identity.email})).success) {
    return reply({error: 'Please wait before retrying'}, 429);
  }
  if (Number(request.headers.get('content-length')) > 2048) return reply({error: 'Approval request too large'}, 413);
  const text = await request.text();
  if (text.length > 2048) return reply({error: 'Approval request too large'}, 413);
  let body;
  try { body = JSON.parse(text); } catch { return reply({error: 'Invalid approval request'}, 400); }
  if (body?.action !== 'rerun_failed_validation' || !validNumber(body.runId) || !validNumber(body.attempt) ||
      typeof body.commit !== 'string' || !/^[a-f0-9]{40}$/.test(body.commit) ||
      body.confirmation !== 'RERUN ' + body.runId + ' ATTEMPT ' + body.attempt ||
      !['approve', 'reject', 'status'].includes(body.decision)) {
    return reply({error: 'Approval must identify the exact validation run and attempt'}, 400);
  }
  const {decision, runId, attempt, commit} = body;
  const ledger = env.ADMIN_APPROVALS.getByName(String(runId) + ':' + attempt);
  return ledger.fetch('https://approval.internal/decision', {
    method: 'POST',
    body: JSON.stringify({decision, runId, attempt, commit, actor: verified.identity.email})
  });
}

export async function executeApproval(storage, token, request, fetcher = fetch) {
  const {decision, runId, attempt, commit, actor} = request;
  const headers = {accept: 'application/vnd.github+json', authorization: 'Bearer ' + token, 'user-agent': 'AdigunControl'};
  const call = (suffix = '', method = 'GET') => fetcher(api + runId + suffix, {
    method, headers, redirect: 'manual', signal: AbortSignal.timeout(8000)
  });
  const readRun = async () => {
    const response = await call();
    if (!response.ok) throw new Error('Run unavailable');
    return response.json();
  };
  const existing = await storage.get('decision');
  if (existing) {
    if (existing.commit !== commit) return reply({error: 'Approval target changed'}, 409);
    if (['dispatching', 'submitted', 'unconfirmed'].includes(existing.status)) {
      try {
        const run = await readRun();
        if (matches(run, request) && run.run_attempt > attempt) {
          const observed = {...existing, status: 'verified', observedAttempt: run.run_attempt};
          await storage.put('decision', observed);
          return reply(observed);
        }
      } catch {
        // Retain the previous outcome when GitHub has no verifiable evidence.
      }
    }
    return reply(existing);
  }
  if (decision === 'status') return reply({status: 'awaiting-decision'});
  let run;
  try { run = await readRun(); } catch { return reply({error: 'GitHub validation run unavailable'}, 502); }
  if (!matches(run, request) || run.run_attempt !== attempt || !eligiblePreviewValidation(run)) {
    return reply({error: 'This run is no longer eligible for a preview rerun'}, 409);
  }
  const recorded = await storage.transaction(async txn => {
    const previous = await txn.get('decision');
    if (previous) return {existing: previous};
    const entry = {runId, attempt, commit, actor, status: decision === 'reject' ? 'rejected' : 'dispatching',
      decidedAt: new Date().toISOString(), url: 'https://github.com/' + repo + '/actions/runs/' + runId};
    await txn.put('decision', entry);
    return {entry};
  });
  if (recorded.existing) return reply(recorded.existing);
  const entry = recorded.entry;
  if (decision === 'reject') return reply(entry);

  let status = 'unconfirmed';
  try {
    const response = await call('/rerun-failed-jobs', 'POST');
    if (response.status === 201) status = 'submitted';
    else if ([400, 401, 403, 404, 422].includes(response.status)) status = 'failed';
  } catch {
    // A request that may have reached GitHub is never dispatched a second time.
  }
  const outcome = await storage.transaction(async txn => {
    const current = await txn.get('decision');
    if (current.status === 'verified') return current;
    const updated = {...entry, status};
    await txn.put('decision', updated);
    return updated;
  });
  return reply(outcome);
}
