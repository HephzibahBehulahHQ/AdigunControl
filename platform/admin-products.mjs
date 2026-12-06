// Read-only observation of the public catalogue; never a dependency of product runtimes.
export const publicProductSource = 'https://hephzibahbehulah.com/assets/home-products.json';
const divisions = new Set(['Elektroniker', 'Trading', 'AI', 'Evangelist', 'Politics']);
const maxBytes = 256 * 1024;
const reply = (data, status = 200) => Response.json(data, {status, headers: {'cache-control': 'private, no-store', 'x-content-type-options': 'nosniff'}});
export function catalogueProducts(document) {
  if (document?.version !== 1 || !Array.isArray(document.products) || document.products.length > 200) throw Error('Invalid public catalogue contract');
  const products = [], seen = new Set();
  for (const entry of document.products) {
    if (!entry || typeof entry.name !== 'string' || entry.name.trim().length < 1 || entry.name.length > 160 ||
        typeof entry.description !== 'string' || !entry.description.trim() || entry.description.length > 3000 ||
        !divisions.has(entry.division) || typeof entry.url !== 'string') throw Error('Invalid public product entry');
    const url = new URL(entry.url);
    if (url.protocol !== 'https:' || !/^adigun[a-z0-9-]+\.hephzibahbehulah\.com$/.test(url.hostname) ||
        url.username || url.password || url.port || url.pathname !== '/' || url.search || url.hash) throw Error('Unexpected public product address');
    if (seen.has(url.href)) throw Error('Duplicate public product address');
    seen.add(url.href);
    products.push({name: entry.name, description: entry.description, division: entry.division, url: url.href});
  }
  return products;
}
async function boundedJson(response) {
  if (Number(response.headers.get('content-length')) > maxBytes || !response.body) throw Error('Invalid catalogue response size');
  const reader = response.body.getReader(), chunks = []; let size = 0;
  try {
    while (true) {
      const {done, value} = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw Error('Catalogue exceeds size limit'); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const bytes = new Uint8Array(size); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
export async function adminProducts(request, env, verified, {fetcher = fetch, now = () => new Date().toISOString()} = {}) {
  if (!verified?.ok || !verified.identity?.email) return reply({error: 'Verified owner session required'}, 401);
  if (verified.identity.role !== 'Owner') return reply({error: 'Owner access required'}, 403);
  if (request.method !== 'GET') return reply({error: 'Read-only catalogue endpoint'}, 405);
  if (!env.ADMIN_AI_LIMITER?.limit) return reply({error: 'Catalogue observation is not configured'}, 503);
  if (!(await env.ADMIN_AI_LIMITER.limit({key: 'admin-products:' + verified.identity.email})).success) return reply({error: 'Please wait before refreshing'}, 429);
  try {
    const upstream = await fetcher(publicProductSource, {method: 'GET', headers: {accept: 'application/json'},
      redirect: 'manual', cache: 'no-store', signal: AbortSignal.timeout(10000)});
    if (!upstream.ok || !upstream.headers.get('content-type')?.includes('application/json')) throw Error('Catalogue unavailable');
    return reply({products: catalogueProducts(await boundedJson(upstream)), source: publicProductSource, observedAt: now(),
      coverage: 'Public catalogue declarations only; not live health or administration capability.'});
  } catch { return reply({error: 'Public catalogue could not be verified. No product health or inventory conclusion can be drawn.'}, 502); }
}
