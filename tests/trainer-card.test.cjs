const test=require('node:test');
const assert=require('node:assert/strict');
const cards=require('../shared/trainer-card.js');
test('answer and solution are independent closed native disclosures',()=>{
  const html=cards.fold('answer','42')+cards.fold('solution','<button>Показать шаг</button>');
  assert.match(html,/data-trainer-fold="answer"><summary>Ответ/);
  assert.match(html,/data-trainer-fold="solution"><summary>Разбор/);
  assert.doesNotMatch(html,/<details[^>]*\sopen\b/);
});
test('copy and custom attributes keep subject handlers',()=>{
  const html=cards.fold('proof','<p>Formula</p>',{copy:true,className:'study',attrs:'id="proof-1"'});
  assert.match(html,/class="trainer-fold study" data-trainer-fold="proof" id="proof-1"/);
  assert.match(html,/data-copy-title="Доказательство"/);
  assert.match(html,/<div class="trainer-fold-body"><p>Formula<\/p>/);
});
test('remember only same card disclosures, reset new attempts',()=>{
  const el=(role,open=false)=>({dataset:{trainerFold:role},open});
  const host={children:[],querySelectorAll(){return this.children}};
  cards.begin(host,'a');host.children=[el('answer',true),el('solution')];cards.end(host);
  cards.begin(host,'b');host.children=[el('answer'),el('solution')];cards.end(host);
  assert.deepEqual(host.children.map(x=>x.open),[false,false]);
  cards.begin(host,'a');host.children=[el('answer'),el('solution')];cards.end(host);
  assert.deepEqual(host.children.map(x=>x.open),[true,false]);
  cards.begin(host,'a',{reset:true});host.children=[el('answer'),el('solution')];cards.end(host);
  assert.deepEqual(host.children.map(x=>x.open),[false,false]);
});
test('restore by section role and repeated role order, not unrelated disclosures',()=>{
  const el=(role,open=false)=>({dataset:{trainerFold:role},open});
  const host={children:[el('answer'),el('solution',true),el('answer',true)],querySelectorAll(){return this.children}};
  const value=cards.read(host);
  host.children=[el('solution'),el('answer'),el('answer'),el('proof')];cards.apply(host,value);
  assert.deepEqual(host.children.map(x=>x.open),[true,false,true,false]);
});
