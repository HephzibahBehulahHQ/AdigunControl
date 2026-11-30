const limit = 100;
const reply = (body, status = 200) => Response.json(body, {status, headers: {'cache-control': 'private, no-store'}});

export async function adminIncidents(request, env, verified, fetcher = fetch, now = Date.now) {
  if (!verified?.identity?.email) return reply({error: 'Owner sign-in required'}, 401);
  if (request.method !== 'GET') return reply({error: 'Read-only endpoint'}, 405);
  const account = env.ADIGUN_CLOUDFLARE_ACCOUNT_ID;
  const token = env.ADIGUN_ACCESS_AUDIT_TOKEN;
  const hostname = new URL(request.url).hostname;
  if (!token || !/^[a-f0-9]{32}$/i.test(account ?? '') || !env.ADMIN_AI_LIMITER?.limit) {
    return reply({status: 'not-configured', events: []});
  }
  if (!(await env.ADMIN_AI_LIMITER.limit({key: 'admin-incidents:' + verified.identity.email})).success) {
    return reply({error: 'Please wait before refreshing'}, 429);
  }

  const timestamp = now();
  const checkedAt = new Date(timestamp).toISOString();
  const since = new Date(timestamp - 86400000).toISOString();
  const source = 'https://one.dash.cloudflare.com/' + account + '/logs/access';
  const url = new URL('https://api.cloudflare.com/client/v4/accounts/' + account + '/access/logs/access_requests');
  url.search = new URLSearchParams({
    since, until: checkedAt, direction: 'desc', limit: String(limit),
    fields: 'allowed,app_domain,created_at,ray_id'
  });
  try {
    const response = await fetcher(url, {
      headers: {authorization: 'Bearer ' + token}, redirect: 'manual', signal: AbortSignal.timeout(8000)
    });
    if (!response.ok) throw new Error('Access audit API unavailable');
    const {success, result} = await response.json();
    if (!success || !Array.isArray(result)) throw new Error('Invalid Access audit response');
    const events = [];
    for (const entry of result.slice(0, limit)) {
      if (entry?.allowed !== false || typeof entry.app_domain !== 'string' || !Number.isFinite(Date.parse(entry.created_at))) continue;
      const domain = URL.parse(entry.app_domain.includes('://') ? entry.app_domain : 'https://' + entry.app_domain);
      if (domain?.hostname !== hostname) continue;
      const rayId = typeof entry.ray_id === 'string' && /^[a-f0-9]{16}$/i.test(entry.ray_id) ? entry.ray_id : null;
      events.push({createdAt: entry.created_at, rayId});
    }
    return reply({status: 'observed', checkedAt, since, events, source, truncated: result.length >= limit});
  } catch {
    return reply({status: 'unavailable', checkedAt, events: [], source});
  }
}
