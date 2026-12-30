const test=require('node:test'),assert=require('node:assert/strict');
const S=require('../shared/trainer-shell.js'),J=require('../shared/trainer-journal.js'),C=require('../shared/trainer-clipboard.js'),A=require('../shared/trainer-assessment.js');
test('new trainer can render canonical tabs with explicit subset and stable adapter IDs',()=>{
  const html=S.tabs([{id:'pred',role:'theory',panel:'p1'},{id:'exam',role:'variants',attrs:'data-tab="ticket"'}]);
  assert.match(html,/data-trainer-tab="theory" id="pred" aria-controls="p1".*Теория/);
  assert.match(html,/data-tab="ticket">Варианты/);assert.doesNotMatch(html,/Задачи/);
});
test('variant header is one common template, top lifecycle controls and subject settings slot',()=>{
  const html=S.variantHeader({ids:{complete:'finishMock',random:'newMock',status:'status2',current:'current2'},settingsHTML:'<select id="duration"></select>',codeHelp:'<code>N8</code>'});
  for(const id of ['finishMock','newMock','status2','current2','duration','ticket-history-count','ticket-code-form'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id);
  assert.match(html,/id="finishMock">Завершить вариант|id="finishMock"[^>]*>Завершить вариант/);
  assert.doesNotMatch(html,/ticket-finish-bottom/);
});
test('collapsed journal with numeric count and scope, and copy controls with escaped title',()=>{
  assert.equal((J.fold('<p>notes</p>',{count:3,scope:'du:<7>'}).match(/\bopen\b/g)||[]).length,0);
  assert.match(J.fold('',{count:3,scope:'du:<7>'}),/data-journal-scope="du:&lt;7&gt;".*\(3\)/);
  assert.match(C.button('condition',{title:'x"y'}),/data-copy-title="x&quot;y"/);
});
test('canonical three grades and explicit independent assessment guard',()=>{
  assert.deepEqual(A.GRADES,{REPEAT:0,HELP:1,INDEPENDENT:2});
  assert.equal(A.label(1),'С подсказкой');assert.equal(A.normalize('1'),null);
  assert.equal(A.canMarkIndependent({helpSeen:true}),false);
  assert.equal(A.canMarkIndependent({helpSeen:true,completedBeforeReveal:true}),true);
  assert.equal(A.manualHints(2,5),0);assert.equal(A.manualHints(1,5),5);assert.equal(A.manualHints(0,5),5);
  assert.match(A.panel({heading:'Проверка',actionsHTML:A.buttons()}),/trainer-assessment-panel.*Проверка.*trainer-assessment-actions.*С подсказкой/);
});
