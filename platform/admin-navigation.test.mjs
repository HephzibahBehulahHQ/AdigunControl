import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {ADMIN_NAV_GROUPS, ADMIN_VIEWS, navigationForRole, permittedView} from '../apps/admin/_hb/operations/operations-model.js';
const views = role => navigationForRole(role).flatMap(group => group.items.map(item => item.view));
test('six task groups cover each existing operational view exactly once', () => {
 assert.equal(ADMIN_NAV_GROUPS.length, 6);
 const owner = views('Owner');
 assert.equal(owner.length, new Set(owner).size);
 assert.deepEqual([...owner].sort(), Object.keys(ADMIN_VIEWS).sort());
 for (const group of ADMIN_NAV_GROUPS) for (const item of group.items) assert.equal(item.href, '/#' + item.view);
 assert.ok(Object.isFrozen(ADMIN_NAV_GROUPS[0].items[0]));
});
test('only verified roles receive permitted destinations and no empty groups', () => {
 for (const role of [undefined, null, '', 'owner', 'Administrator', '__proto__']) assert.deepEqual(navigationForRole(role), []);
 assert.deepEqual(views('Viewer'), ['overview','releases']);
 assert.deepEqual(views('Operator'), ['overview','releases','users','siem','incidents','audit']);
 for (const role of ['Owner','Operator','Viewer']) for (const group of navigationForRole(role)) {
   assert.ok(group.items.length);
   for (const item of group.items) assert.equal(permittedView(item.view, role), item.view);
 }
 assert.equal(navigationForRole('Viewer').some(group => group.label === 'People & Access'), false);
});
test('task labels accurately describe existing evidence without invented case/publish capabilities', () => {
 const labels = ADMIN_NAV_GROUPS.flatMap(group => group.items.map(item => item.label)).join(' ');
 assert.match(labels, /Passive asset checks/); assert.match(labels, /Access denials/);
 assert.match(labels, /catalogue review/); assert.match(labels, /Account action audit/);
 assert.doesNotMatch(labels, /case manager|deploy all|publish now|settings editor/i);
});
test('shared shell leaves legacy content/deep-link routing intact but removes old sidebar presentation', async () => {
 const source = await readFile(new URL('./admin-shell.js', import.meta.url),'utf8');
 assert.match(source, /legacyNavigation\.content\.append\(\.\.\.sidebar\.childNodes\)/);
 assert.match(source, /navigationForRole\(role\)/);
 assert.match(source, /renderNavigation\(null\)/);
 assert.doesNotMatch(source, /workspaceNav|WORKSPACES/);
 assert.match(source, /if \(!operations\) bindWorkspace\(sidebar\)/);
 assert.match(source, /sections\.find\(section => section === anchor \|\| section\.contains\(anchor\)\)/);
});
