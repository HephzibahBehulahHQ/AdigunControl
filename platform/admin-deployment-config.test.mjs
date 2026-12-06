import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {adminDeploymentConfiguration} from './admin-deployment-config.mjs';
const base=JSON.parse(fs.readFileSync(new URL('../wrangler.json',import.meta.url),'utf8'));
test('production proposal retains its Sandbox without adding preview-only state or variables',()=>{
 const config=adminDeploymentConfiguration(base,'production');
 assert.equal(config.name,'adigun-control');assert.equal(config.vars.ADIGUN_ADMIN_HOST,'admin.hephzibahbehulah.com');
 assert.equal(config.vars.ADIGUN_CLOUDFLARE_ACCOUNT_ID,undefined);assert.deepEqual(config.durable_objects.bindings.map(x=>x.name),['Sandbox']);
 assert.deepEqual(config.migrations,[base.migrations[0]]);assert.equal(config.main,'backend/workers/worker-admin-production.mjs');
 assert.deepEqual(config.secrets,base.secrets);assert.deepEqual(config.ratelimits,base.ratelimits);assert.deepEqual(config.ai,base.ai);assert.deepEqual(config.ai_search_namespaces,base.ai_search_namespaces);
 assert.deepEqual(config.containers[0].images,base.containers[0].images);assert.equal(config.containers[0].scheduling_policy,base.containers[0].scheduling_policy);
});
test('preview proposal retains its existing ledger, images, migration history and metadata variables',()=>{
 const before=JSON.stringify(base),config=adminDeploymentConfiguration(base,'preview');
 assert.equal(config.name,'adigun-control-preview');assert.equal(config.vars.ADIGUN_ADMIN_HOST,'admin-preview.hephzibahbehulah.com');
 assert.deepEqual(config.durable_objects,base.durable_objects);assert.deepEqual(config.migrations,base.migrations);assert.deepEqual(config.vars,base.vars);
 assert.equal(config.main,base.main);assert.equal(JSON.stringify(base),before);
});
test('both stage profiles keep public preview URLs disabled and declare no domain or route changes',()=>{
 for(const target of ['preview','production']){const config=adminDeploymentConfiguration(base,target);assert.equal(config.workers_dev,false);assert.equal(config.preview_urls,false);assert.deepEqual(config.routes,[]);assert.equal(config.assets.run_worker_first,true);}
});
test('unreviewed profiles, mixed ledger migrations and insecure asset dispatch fail before writing anything',()=>{
 for(const target of ['__proto__','constructor','../../other'])assert.throws(()=>adminDeploymentConfiguration(base,target));
 assert.throws(()=>adminDeploymentConfiguration({...base,assets:{...base.assets,run_worker_first:false}},'preview'),/authenticated Worker/);
 const mixed=structuredClone(base);mixed.migrations[1].new_sqlite_classes.push('UnrelatedExistingClass');assert.throws(()=>adminDeploymentConfiguration(mixed,'production'),/migration history/);
 const foreign=structuredClone(base);foreign.durable_objects.bindings[1].script_name='another-worker';assert.throws(()=>adminDeploymentConfiguration(foreign,'production'),/binding profile/);
});
