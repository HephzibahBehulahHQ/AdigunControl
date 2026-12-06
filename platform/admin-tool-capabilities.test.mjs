import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
const source = fs.readFileSync(new URL('../js/mega-tools.js', import.meta.url), 'utf8');
function fixture(tools) {
  const fields = Object.fromEntries(['resourceToolModal','resourceToolBody','resourceToolTitle','megaCalculate','megaClear','megaResult'].map(id => [id, {innerHTML:'',textContent:'',classList:{add(){},remove(){}},setAttribute(){},querySelectorAll:()=>[]} ]));
  for (let i=0;i<4;i++) fields['megaInput'+i]={type:'number',value:i===0?'12':i===1?'2':''};
  const window = {__HBMegaTools: tools};
  vm.runInNewContext(source, {window,document:{getElementById:id=>fields[id],addEventListener(){}},console});
  return {window,fields};
}
test('reference-only catalogue entries never pretend to calculate or inject source markup',()=>{
  const {window,fields}=fixture([{id:'reference',name:'Unimplemented specialist worksheet',category:'Engineering',source:'<img src=x onerror=alert(1)>'}]);
  window.HBMegaToolOpen('reference');
  assert.match(fields.resourceToolBody.innerHTML,/REFERENCE/);
  assert.match(fields.resourceToolBody.innerHTML,/not implemented/);
  assert.doesNotMatch(fields.resourceToolBody.innerHTML,/id="megaCalculate"|<input|<img/);
  assert.match(fields.resourceToolBody.innerHTML,/&lt;img/);
});
test('existing executable calculator keeps its real inputs and result',()=>{
  const {window,fields}=fixture([{id:'power',name:'Power',category:'Electrical'}]);
  window.HBMegaToolOpen('power');
  assert.match(fields.resourceToolBody.innerHTML,/id="megaCalculate"/);
  fields.megaCalculate.onclick();
  assert.equal(fields.megaResult.textContent,'P = 24.000000 W');
});
