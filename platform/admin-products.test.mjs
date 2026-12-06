import assert from 'node:assert/strict';
import test from 'node:test';
import {adminProducts, catalogueProducts, publicProductSource} from './admin-products.mjs';
import {createPlatform, resolveRoute} from './router.mjs';
const origin = 'https://admin.hephzibahbehulah.com';
const identity = {ok: true, identity: {email: 'owner@example.test', role: 'Owner'}};
const document = {version: 1, products: [{name: 'Product', description: 'Public capabilities', division: 'Elektroniker', url: 'https://adigunexample.hephzibahbehulah.com/', privateField: 'must not cross boundary'}]};
const env = {ADMIN_AI_LIMITER: {limit: async () => ({success: true})}};
test('Owner catalogue read requests only the fixed public source without credentials or arbitrary target', async () => {
  let calls = 0;
  const response = await adminProducts(new Request(origin + '/api/admin/products?url=https://evil.example/', {headers: {authorization: 'do-not-forward',cookie:'private'}}), env, identity, {fetcher: async (url, init) => {
    calls++; assert.equal(url, publicProductSource); assert.equal(init.redirect, 'manual'); assert.deepEqual(init.headers, {accept: 'application/json'});
    return Response.json(document);
  }, now: () => '2026-12-06T00:00:00Z'});
  assert.equal(response.status, 200); assert.equal(response.headers.get('cache-control'), 'private, no-store');
  const body = await response.json(); assert.equal(body.products.length, 1); assert.equal(body.observedAt, '2026-12-06T00:00:00Z'); assert.equal(body.products[0].privateField, undefined); assert.equal(calls, 1);
});
test('catalogue validation rejects unowned addresses, invalid brands, duplicates and schema drift', () => {
  for (const change of [{url:'javascript:alert(1)'},{url:'https://adigunexample.hephzibahbehulah.com.evil.example/'},{url:'https://user@adigunexample.hephzibahbehulah.com/'},{url:'https://adigunexample.hephzibahbehulah.com/?token=x'},{division:'Unknown'}]) assert.throws(() => catalogueProducts({version:1,products:[{...document.products[0],...change}]}));
  assert.throws(() => catalogueProducts({version:2,products:[]})); assert.throws(() => catalogueProducts({version:1,products:[document.products[0],document.products[0]]}));
});
test('roles, methods, missing limiters and rate limits fail before upstream access', async () => {
  const fetcher = () => assert.fail('Unexpected upstream request'); const request = new Request(origin+'/api/admin/products');
  assert.equal((await adminProducts(request,env,{ok:false},{fetcher})).status,401);
  for (const role of ['Operator','Viewer']) assert.equal((await adminProducts(request,env,{...identity,identity:{...identity.identity,role}},{fetcher})).status,403);
  assert.equal((await adminProducts(new Request(request,{method:'POST'}),env,identity,{fetcher})).status,405);
  assert.equal((await adminProducts(request,{},identity,{fetcher})).status,503);
  assert.equal((await adminProducts(request,{ADMIN_AI_LIMITER:{limit:async()=>({success:false})}},identity,{fetcher})).status,429);
});
test('invalid, oversized or redirecting sources remain unavailable rather than a healthy empty inventory',async()=>{
  const request = new Request(origin+'/api/admin/products');
  for (const response of [new Response('',{status:302,headers:{location:'https://evil.example/'}}),new Response('not json'),Response.json({version:1,products:[{name:'bad'}]}),new Response('x'.repeat(262145),{headers:{'content-type':'application/json'}})]) assert.equal((await adminProducts(request,env,identity,{fetcher:async()=>response})).status,502);
});
test('product catalogue API is private and owner-only at the router boundary',async()=>{
  for(const host of ['hephzibahbehulah.com','cyber.hephzibahbehulah.com']) assert.equal(resolveRoute(new URL('https://'+host+'/api/admin/products')).status,404);
  for(const role of ['Operator','Viewer']) {
    const worker=createPlatform({verifyAdmin:async()=>({...identity,identity:{...identity.identity,role}})});
    assert.equal((await worker.fetch(new Request(origin+'/api/admin/products'),env)).status,403);
  }
});
