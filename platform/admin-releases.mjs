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

  try {
    const url = new URL(github + '/actions/workflows/admin-validation.yml/runs');
    url.search = new URLSearchParams({head_sha: commit, per_page: '20'});
    const headers = {'accept': 'application/vnd.github+json', 'user-agent': 'AdigunControl'};
    if (env.GITHUB_TOKEN) headers.authorization = 'Bearer ' + env.GITHUB_TOKEN;
    let response = await fetcher(url, {headers, redirect: 'manual', signal: AbortSignal.timeout(8000)});
    if ([401, 403, 404].includes(response.status) && headers.authorization) {
      delete headers.authorization;
      response = await fetcher(url, {headers, redirect: 'manual', signal: AbortSignal.timeout(8000)});
    }
    if (!response.ok) return reply(result);
    const {workflow_runs: runs} = await response.json();
    if (!Array.isArray(runs)) return reply(result);
    result.runs = runs.filter(run => run?.head_sha?.toLowerCase() === commit && Number.isSafeInteger(run.id) && run.id > 0)
      .map(({id, status, conclusion, created_at}) => ({
        id, status, conclusion, createdAt: created_at, url: 'https://github.com/' + repository + '/actions/runs/' + id
      }));
    const latest = result.runs[0];
    result.verification = !latest ? 'no-matching-run'
      : latest.status !== 'completed' ? 'pending'
      : latest.conclusion === 'success' ? 'passed' : 'unsuccessful';
  } catch {
    // Report unavailable evidence without exposing credentials or upstream errors.
  }
  return reply(result);
}
