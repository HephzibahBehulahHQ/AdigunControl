import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TARGETS, INVENTORY_SQL, inspectProductAccountInfrastructure as inspect} from './product-account-infrastructure-preflight.mjs';
function fixture(change = {}) {
  const calls = []; const token = 'never-print-this-private-test-token';
  const fetcher = async (input, init) => {
    const url = new URL(input); calls.push({url, init});
    assert.equal(url.origin, 'https://api.supabase.com');
    assert.equal(init.redirect, 'error'); assert.equal(init.headers.authorization, 'Bearer ' + token);
    if (url.pathname.endsWith('/functions')) {
      assert.equal(init.method, 'GET'); assert.equal(init.body, undefined);
      return change.functionsResponse?.() ?? Response.json([{slug: TARGETS[0].functionSlug, status: 'ACTIVE', private_metadata: token}, {slug: 'unrelated-private-function', status: 'ACTIVE'}]);
    }
    assert.ok(url.pathname.endsWith('/database/query/read-only'));
    assert.equal(init.method, 'POST'); assert.deepEqual(JSON.parse(init.body), {query: INVENTORY_SQL});
    return change.schemaResponse?.() ?? Response.json(TARGETS.map(t => ({schema_name: t.proposedSchema, present: false})));
  };
  return {calls, token, fetcher};
}
test('reads only fixed function metadata and namespace existence; no users, secrets or writes', async () => {
  const f = fixture(); const receipt = await inspect(f);
  assert.equal(f.calls.length, 2); assert.equal(receipt.metadataObserved, true);
  assert.equal(receipt.products.length, 6); assert.equal(receipt.products[0].proposedFunctionActive, true);
  for (const key of ['readyForAccountRollout','userRecordsRead','secretValuesRead','databaseWrites','functionsDeployed','secretsModified','routesModified']) assert.equal(receipt[key], false);
  assert.doesNotMatch(JSON.stringify(receipt), /never-print|unrelated-private|private_metadata/);
  assert.doesNotMatch(INVENTORY_SQL, /\b(insert|update|delete|create|alter|drop|grant|revoke|truncate|execute|call)\b/i);
  assert.doesNotMatch(INVENTORY_SQL, /\b(auth|public)\./i);
});
test('missing credentials and unknown provider never perform a request', async () => {
  const f = fixture(); assert.equal((await inspect({...f, token: ''})).error, 'MANAGEMENT_CREDENTIAL_UNAVAILABLE');
  await assert.rejects(inspect({...f, projectRef: 'different'}), /TARGET_REJECTED/); assert.equal(f.calls.length, 0);
});
test('unauthorised and malformed provider results are sanitised, not misreported as missing infrastructure', async () => {
  for (const functionsResponse of [() => Response.json({private: 'secret'}, {status: 403}), () => Response.json({error: 'unknown'})]) {
    const f = fixture({functionsResponse}); const r = await inspect(f); assert.equal(r.metadataObserved, false); assert.equal(r.products, undefined); assert.equal(f.calls.length, 1);
  }
  for (const rows of [[], TARGETS.map(t => ({schema_name:t.proposedSchema,present:'false'})), TARGETS.map(() => ({schema_name:TARGETS[0].proposedSchema,present:false}))]) {
    const f = fixture({schemaResponse: () => Response.json(rows)}); assert.equal((await inspect(f)).metadataObserved, false);
  }
});
test('provider exceptions and oversized bodies never leak their content or credentials', async () => {
  const f = fixture(); const r = await inspect({...f, fetcher: async () => { throw Error(f.token); }});
  assert.equal(r.error, 'PRODUCT_ACCOUNT_METADATA_UNAVAILABLE'); assert.doesNotMatch(JSON.stringify(r), /never-print/);
  const big = fixture({functionsResponse: () => new Response('x'.repeat(524289))}); assert.equal((await inspect(big)).metadataObserved, false);
});
