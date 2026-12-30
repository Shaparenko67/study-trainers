const test=require('node:test');
const assert=require('node:assert/strict');
const assessment=require('../shared/trainer-assessment.js'),variants=require('../shared/trainer-variants.js');
test('one immutable label source for regular cards and variants',()=>{
 assert.equal(assessment.undoLabel,'Отменить оценку');
 assert.deepEqual(assessment.labels,['Повторить','С подсказкой или разбором','Самостоятельно']);
 assert.equal(variants.labels.grades,assessment.labels);assert.ok(Object.isFrozen(assessment.labels));
});
test('buttons retain subject action, grade state, disabled state and data escaping',()=>{
 const html=assessment.button(1,{className:'u-btn',attrs:{'data-act':'ticket-grade','data-id':'a"b'},pressed:true,disabled:true});
 assert.match(html,/class="trainer-assessment-button u-btn"/);
 assert.match(html,/data-act="ticket-grade"/);assert.match(html,/data-id="a&quot;b"/);
 assert.match(html,/data-assessment-grade="1" aria-pressed="true" disabled/);
 assert.match(html,/>С подсказкой или разбором<\/button>/);
 assert.throws(()=>assessment.button(5),/Unknown/);
 assert.throws(()=>assessment.button(1,{attrs:{onclick:'oops'}}),/Invalid/);
});
test('binary subject supplies only its existing two grades and updates label independently of action',()=>{
 const html=assessment.buttons(g=>({attrs:{'data-r':g===2?'ok':'bad'}}),[2,0]);
 assert.equal((html.match(/<button/g)||[]).length,2);assert.doesNotMatch(html,/С подсказкой/);
 const el={textContent:'',dataset:{r:'clean'}};assessment.setLabel(el,1);
 assert.equal(el.textContent,assessment.labels[1]);assert.equal(el.dataset.r,'clean');
});
