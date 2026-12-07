import {pathToFileURL} from 'node:url';

// Fixed, already configured provider. Metadata only; no account or credential APIs.
const PROJECT = 'vnckoocsookbaqalybje';
export const TARGETS = Object.freeze([
  ['AdigunOscilloscope', 'adigunoscilloscope'],
  ['AdigunCyberSpace', 'adiguncyberspace'],
  ['AdigunMachineLearning', 'adigunmachinelearning'],
  ['AdigunIoT', 'adiguniot'],
  ['AdigunDrawSheet', 'adigundrawsheet'],
  ['AdigunMultiEditor', 'adigunmultieditor'],
].map(([product, prefix]) => Object.freeze({product, functionSlug: prefix + '-accounts', proposedSchema: prefix + '_private'})));
export const INVENTORY_SQL = `select expected.schema_name, exists (
  select 1 from pg_catalog.pg_namespace actual where actual.nspname = expected.schema_name
) as present from (values ${TARGETS.map(t => "('" + t.proposedSchema + "')").join(',')}) expected(schema_name) order by expected.schema_name`;
const failure = () => Error('PRODUCT_ACCOUNT_METADATA_UNAVAILABLE');
async function boundedJSON(response) {
  if (!response.ok || !response.body) throw failure();
  const reader = response.body.getReader(); let total = 0; const chunks = [];
  try {
    for (;;) {
      const {done, value} = await reader.read(); if (done) break;
      total += value.byteLength; if (total > 524288) throw failure();
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  try { return JSON.parse(new TextDecoder().decode(bytes)); } catch { throw failure(); }
}
export async function inspectProductAccountInfrastructure({token, fetcher = fetch, projectRef = PROJECT} = {}) {
  if (projectRef !== PROJECT) throw Error('PRODUCT_ACCOUNT_PROVIDER_TARGET_REJECTED');
  const receipt = {readOnly: true, credentialAvailable: typeof token === 'string' && token.length > 0,
    providerRequests: 0, userRecordsRead: false, secretValuesRead: false, databaseWrites: false,
    functionsDeployed: false, secretsModified: false, routesModified: false, readyForAccountRollout: false};
  if (!receipt.credentialAvailable) return {...receipt, error: 'MANAGEMENT_CREDENTIAL_UNAVAILABLE'};
  async function request(endpoint, body) {
    const allowed = endpoint === '/functions' && body === undefined || endpoint === '/database/query/read-only' && body?.query === INVENTORY_SQL;
    if (!allowed) throw failure();
    receipt.providerRequests++;
    return boundedJSON(await fetcher('https://api.supabase.com/v1/projects/' + PROJECT + endpoint,
      {method: body ? 'POST' : 'GET', headers: {authorization: 'Bearer ' + token, 'content-type': 'application/json'},
        ...(body ? {body: JSON.stringify(body)} : {}), redirect: 'error', signal: AbortSignal.timeout(20000)}));
  }
  try {
    const functions = await request('/functions');
    if (!Array.isArray(functions)) throw failure();
    const schemas = await request('/database/query/read-only', {query: INVENTORY_SQL});
    if (!Array.isArray(schemas) || schemas.length !== TARGETS.length) throw failure();
    const schemaMap = new Map();
    for (const row of schemas) {
      if (!TARGETS.some(t => t.proposedSchema === row.schema_name) || typeof row.present !== 'boolean' || schemaMap.has(row.schema_name)) throw failure();
      schemaMap.set(row.schema_name, row.present);
    }
    receipt.products = TARGETS.map(target => {
      const found = functions.filter(f => f?.slug === target.functionSlug);
      if (found.length > 1 || found.length === 1 && typeof found[0].status !== 'string') throw failure();
      return {product: target.product, proposedFunctionPresent: found.length === 1,
        proposedFunctionActive: found.length === 1 && found[0].status === 'ACTIVE',
        proposedSchemaPresent: schemaMap.get(target.proposedSchema)};
    });
    receipt.metadataObserved = true;
    receipt.limitation = 'Fixed proposed names only; absent names do not prove no other account integration exists. Metadata does not prove write permissions or a working account flow.';
    return receipt;
  } catch { return {...receipt, metadataObserved: false, error: 'PRODUCT_ACCOUNT_METADATA_UNAVAILABLE'}; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const receipt = await inspectProductAccountInfrastructure({token: process.env.SUPABASE_ACCESS_TOKEN});
  console.log(JSON.stringify(receipt, null, 2));
  if (!receipt.metadataObserved) process.exitCode = 1;
}
