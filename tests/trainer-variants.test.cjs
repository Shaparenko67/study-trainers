const test=require('node:test');
const assert=require('node:assert/strict');
const V=require('../shared/trainer-variants.js');
const storageKey='trainer-ticket-history-v1:electrical';
const entry=id=>({kind:'p',id:String(id)});
const old=(id,entries,extra={})=>({id,code:entries.map(e=>e.id).join('-'),entries,results:{},startedAt:10,source:'code',...extra});
function harness(stored,opts={}){
  const values=new Map([['progress','unchanged'],['journal','unchanged']]);
  if(stored!==undefined)values.set(storageKey,JSON.stringify(stored));
  const writes=[],storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>{writes.push(k);values.set(k,v)}};
  let n=0,now=100;
  const store=V.create({slug:'electrical',storage,resolveEntry:e=>['19','83','1','2'].includes(e.id),codeFor:es=>es.map(e=>e.id).join('-'),
    uid:()=>String(++n),now:()=>++now,confirm:()=>true,...opts});
  return {store,values,writes};
}
test('legacy attempt metadata survives lifecycle and no progress/journal writes',()=>{
  const existing=old('legacy',[entry(19)],{inputs:{19:['5']},revealed:{19:true},hintLevels:{19:1},
    timerStarted:true,durationMinutes:45,timerElapsedMs:500,results:{'p:19':{grade:2,previousStatus:'guided',appliedStatus:'ok'}}});
  const {store:s,values,writes}=harness({version:1,active:existing,completed:[],paused:[],foo:1});
  assert.equal(s.start([entry(19)]).id,'legacy');
  assert.deepEqual(s.view,existing);assert.equal(s.count(s.view),1);
  const a=s.start([entry(83)],{fresh:true,source:'random'});assert.equal(s.state.paused[0].id,'legacy');
  assert.equal(s.close().id,a.id);assert.equal(s.view,null);assert.equal(s.state.active,null);assert.equal(s.state.viewClosed,true);
  assert.equal(s.open('legacy').id,'legacy');assert.equal(s.state.viewClosed,false);
  assert.equal(s.complete().id,'legacy');assert.equal(s.state.completed.length,1);assert.equal(s.state.active,null);
  assert.equal(s.restore('legacy').finishedAt>0,true);assert.equal(s.repeat().code,'19');assert.notEqual(s.view.id,'legacy');assert.deepEqual(s.view.results,{});
  assert.deepEqual(JSON.parse(values.get(storageKey)).completed[0].inputs,{19:['5']});
  assert.equal(s.state.foo,1);assert.ok(writes.every(k=>k===storageKey));assert.equal(values.get('progress'),'unchanged');assert.equal(values.get('journal'),'unchanged');
});
test('completed view can close without pausing unrelated active, stale route cannot recreate deleted attempt',()=>{
  const {store:s}=harness({version:1,active:old('work',[entry(83)]),paused:[old('paused',[entry(1)])],
    completed:[old('done',[entry(19)],{finishedAt:20})]});
  s.open('done');assert.equal(s.state.active.id,'work');s.close();assert.equal(s.state.active.id,'work');
  s.open('work');assert.equal(s.remove('paused'),true);assert.equal(s.view.id,'work');
  assert.equal(s.remove('work'),true);assert.equal(s.view,null);assert.equal(s.state.viewClosed,true);
  assert.equal(s.restore('work'),null);assert.equal(s.start([entry(83)],{preferredId:'work'}),null);
  assert.equal(s.all().length,1);const fresh=s.start([entry(83)]);assert.notEqual(fresh.id,'work');
  assert.equal(s.complete(),null);fresh.results['p:83']={grade:0};assert.ok(s.complete());
});
test('old missing paused array, duplicate records, unavailable cards preserved, malformed storage not overwritten',()=>{
  const unknown=old('removed',[entry(999)]);
  const {store:s}=harness({version:1,active:unknown,completed:[]});
  assert.equal(s.find('removed').id,'removed');assert.equal(s.open('removed'),null);
  assert.equal(s.start([entry(19)]).code,'19');assert.equal(s.find('removed').id,'removed');
  const corrupt=harness({version:1,active:{bad:true},paused:[],completed:[]});
  const raw=corrupt.values.get(storageKey);assert.equal(corrupt.store.storageAvailable,false);
  assert.equal(corrupt.store.start([entry(1)]),null);assert.equal(corrupt.store.view,null);assert.equal(corrupt.store.save(),false);assert.equal(corrupt.values.get(storageKey),raw);
});
test('generic tokenization: legacy stable IDs and display N aliases, duplicate and mixed rejection',()=>{
  const {store:s}=harness();
  const options={validateTokens:tokens=>tokens.some(t=>/^N/.test(t))&&tokens.some(t=>!/^N\d+$/.test(t))?'Не смешивайте форматы.':true,
    resolveToken:token=>{const id={N1:'19',N2:'83','19':'19','83':'83'}[token];return id?entry(id):null}};
  assert.deepEqual(s.parse(' n1 N2 ',options),s.parse('19-83',options));
  assert.throws(()=>s.parse('N1-83',options),/Не смешивайте/);assert.throws(()=>s.parse('N1-N1',options),/повторяться/);
  assert.throws(()=>s.parse('999',options),/Неизвестный/);assert.throws(()=>s.parse('',options),/1 до 30/);
  assert.throws(()=>s.parse('1-'.repeat(31),options),/1 до 30/);
  assert.equal(s.start(s.parse('N1-N2',options).entries).id,s.start(s.parse('19-83',options).entries).id);
});
test('manual timer, pause on switching, reset, no elapsed while closed',()=>{
  let t=1000;
  const {store:s}=harness(undefined,{createExtra:()=>({timerStarted:false,timerElapsedMs:0,durationMinutes:45})});
  const a=s.start([entry(19)]);
  const timer=V.createTimer({store:s,now:()=>t,durationMinutes:45});
  assert.equal(timer.status().text,'Таймер не запущен');t+=1000;assert.equal(timer.elapsed(),0);
  assert.ok(timer.start());t+=5000;assert.equal(timer.elapsed(),5000);assert.ok(timer.pause());
  t+=15000;assert.equal(timer.elapsed(),5000);assert.ok(timer.start());t+=1000;
  s.start([entry(83)],{fresh:true});assert.equal(a.timerElapsedMs,6000);assert.equal(timer.status().text,'Таймер не запущен');
  s.open(a.id);assert.equal(timer.status().text,'44:54 — пауза');assert.ok(timer.reset());assert.equal(a.timerElapsedMs,0);
  assert.equal(a.timerStarted,false);assert.ok(timer.setDuration(60));assert.equal(timer.remaining(),3600000);
  assert.ok(timer.start());t+=3600001;assert.equal(timer.status().buttonText,'Время вышло');assert.equal(a.timerElapsedMs,3600000);
  timer.dispose();
});
test('replaceTicketURL strips stale ticket route only and retains unrelated state',()=>{
  const location={href:'https://example.test/session/electrical/?ticket=19&x=3#tab'};
  const h={state:{ticketAttemptId:'deleted',other:123},replaceState(state,unused,url){this.state=state;location.href=String(url)}};
  assert.ok(V.replaceTicketURL(null,{history:h,location,stateKey:'ticketAttemptId'}));
  assert.equal(location.href,'https://example.test/session/electrical/?x=3#tab');assert.deepEqual(h.state,{other:123});
  assert.ok(V.replaceTicketURL({id:'a',code:'19'},{history:h,location,stateKey:'ticketAttemptId',codeFor:()=> 'N1'}));
  assert.equal(new URL(location.href).searchParams.get('ticket'),'N1');assert.equal(h.state.ticketAttemptId,'a');
});

test('failed save rolls back deletion and completion; confirmation reread preserves another tab',()=>{
  let failed=false;
  const h={version:1,active:old('work',[entry(1)],{results:{'p:1':{grade:2}}}),paused:[old('del',[entry(2)])],completed:[]};
  let raw=JSON.stringify(h);
  const storage={getItem:()=>raw,setItem:(k,v)=>{if(failed)throw Error('quota');raw=v}};
  const s=V.create({slug:'electrical',storage,resolveEntry:e=>true,codeFor:es=>es.map(e=>e.id).join('-'),confirm:()=>{const r=JSON.parse(raw);r.paused.push(old('other',[entry(83)]));raw=JSON.stringify(r);return true}});
  assert.equal(s.open('work').id,'work');
  failed=true;assert.equal(s.close(),null);assert.equal(s.view.id,'work');assert.equal(s.state.active.id,'work');
  assert.equal(s.complete(),null);assert.equal(s.view.finishedAt,undefined);
  assert.equal(s.remove('del',{confirm:false}),false);assert.equal(s.find('del').id,'del');
  failed=false;assert.equal(s.remove('del'),true);assert.equal(s.find('other').id,'other');assert.equal(JSON.parse(raw).paused.length,1);
});

function concurrentHarness(initial){
  const values=new Map();if(initial!==undefined)values.set(storageKey,JSON.stringify(initial));
  let n=0,clock=1000,fail=false,onWrite;
  const storage={
    get length(){return values.size},key:i=>[...values.keys()][i]??null,
    getItem:k=>values.get(k)??null,
    setItem(k,v){if(fail)throw Error('quota');onWrite?.(k,v);values.set(k,v)}
  };
  const make=()=>V.create({storage,slug:'electrical',resolveEntry:e=>true,codeFor:es=>es.map(e=>e.id).join('-'),
    uid:()=>String(++n),now:()=>++clock,confirm:()=>true});
  return {make,values,storage,now:()=>clock,advance:ms=>clock+=ms,fail:v=>fail=v,onWrite:fn=>onWrite=fn};
}
test('independent tabs preserve both starts and merge distinct grade fields',()=>{
  const h=concurrentHarness(),a=h.make(),b=h.make();
  const first=a.start([entry(1),entry(2)]),second=b.start([entry(19)],{fresh:true});
  assert.ok(a.reload());assert.deepEqual(new Set(a.all().map(x=>x.id)),new Set([first.id,second.id]));
  a.open(first.id);b.open(first.id);
  a.view.results['p:1']={grade:2};a.save();
  b.view.results['p:2']={grade:1};b.save();
  a.reload();assert.deepEqual(a.view.results,{'p:1':{grade:2},'p:2':{grade:1}});
  assert.equal(a.count(a.view),2);
});
test('timer pause and deletion do not erase another tab; stale save cannot resurrect',()=>{
  const h=concurrentHarness(),a=h.make();const first=a.start([entry(1)]),second=a.start([entry(2)],{fresh:true});
  const timer=V.createTimer({store:a,now:h.now});assert.ok(timer.start());
  const b=h.make(),third=b.start([entry(19)],{fresh:true});
  h.advance(500);assert.ok(a.remove(first.id));
  b.reload();assert.equal(b.state.active.id,third.id);assert.ok(b.find(second.id).timerElapsedMs>=500);
  const stale=h.make();stale.open(second.id);
  assert.ok(a.remove(second.id));stale.view.results['p:2']={grade:2};stale.save();
  b.reload();assert.equal(b.find(second.id),null);assert.ok(b.find(third.id));timer.dispose();
});
test('migration retains legacy key and metadata and keeps canonical keys untouched',()=>{
  const initial={version:1,active:old('legacy',[entry(1)],{inputs:{1:['x']},other:{value:1}}),paused:[],completed:[],custom:'legacy'};
  const h=concurrentHarness(initial);h.values.set('progress','original');
  const a=h.make();a.open('legacy');a.view.inputs[1]=['new'];assert.ok(a.save());
  const b=h.make();assert.equal(b.find('legacy').other.value,1);assert.deepEqual(b.find('legacy').inputs,{1:['new']});
  assert.equal(b.state.custom,'legacy');assert.deepEqual(JSON.parse(h.values.get(storageKey)),initial);
  assert.equal(h.values.get('progress'),'original');
});
test('grade compensation restores canonical value on quota failure and never changes other fields',()=>{
  const h=concurrentHarness(),a=h.make();a.start([entry(1)]);
  let canonical={value:'before',other:123},rolled=0;
  h.fail(true);
  assert.equal(a.commitGrade({
    applyCanonical:()=>{const previous=canonical.value;canonical.value='after';return previous},
    change:(attempt)=>{attempt.results['p:1']={grade:2}},
    rollbackCanonical:previous=>{rolled++;if(canonical.value==='after')canonical.value=previous;return true}
  }),false);
  assert.deepEqual(canonical,{value:'before',other:123});assert.equal(rolled,1);assert.deepEqual(a.view.results,{});
  h.fail(false);
  assert.ok(a.commitGrade({
    applyCanonical:()=>{canonical.value='after';return 'receipt'},
    change:(attempt,receipt)=>{assert.equal(receipt,'receipt');attempt.results['p:1']={grade:2}},
    rollbackCanonical:()=>{throw Error('should not rollback')}
  }));
  assert.equal(h.make().state.active.results['p:1'].grade,2);assert.equal(canonical.value,'after');
});
test('grade rejected if another tab deletes during canonical change',()=>{
  const h=concurrentHarness(),a=h.make();const id=a.start([entry(1)]).id,b=h.make();
  let canonical='before';
  assert.equal(a.commitGrade({
    applyCanonical:()=>{canonical='after';b.remove(id);return 'before'},
    change:attempt=>{attempt.results['p:1']={grade:2}},
    rollbackCanonical:receipt=>{if(canonical==='after')canonical=receipt;return true}
  }),false);
  assert.equal(canonical,'before');assert.equal(h.make().find(id),null);
});
test('history keyboard focus survives redraw; unavailable rows keep deletion',()=>{
  const doc={activeElement:null};
  class Element{
    constructor(tag){this.tagName=tag;this.dataset={};this.children=[];this.ownerDocument=doc}
    append(...items){for(const item of items){item.parent=this;this.children.push(item)}}
    replaceChildren(){this.children=[]}
    contains(el){return !!el&&(el===this||this.children.some(c=>c.contains(el)))}
    matches(q){return q==='button'?this.tagName==='button':q==='[data-attempt-id]'?!!this.dataset.attemptId:q===this.tagName}
    querySelectorAll(q){return this.children.flatMap(c=>[...(c.matches(q)?[c]:[]),...c.querySelectorAll(q)])}
    querySelector(q){return this.querySelectorAll(q)[0]||null}
    closest(q){return this.matches(q)?this:this.parent?.closest(q)}
    focus(){doc.activeElement=this}
    addEventListener(){}
  }
  doc.createElement=t=>new Element(t);
  const host=new Element('div'),one=old('one',[entry(1)]),two=old('two',[entry(2)]);
  const options={host,attempts:[one,two],count:()=>0,summary:()=>'',codeFor:a=>a.code,onOpen:()=>{},onDelete:()=>{}};
  V.renderHistoryRows(options);
  host.querySelectorAll('button').find(b=>b.dataset.ticketDelete==='one').focus();
  V.renderHistoryRows(options);
  assert.equal(doc.activeElement.dataset.ticketDelete,'one');
  V.renderHistoryRows({...options,attempts:[two],unavailableEntries:()=>[entry(2)]});
  assert.equal(doc.activeElement.dataset.ticketDelete,'two');
  assert.equal(host.querySelectorAll('button').length,1);
});

test('one compact header progress format, detailed history remains independent',()=>{
  const attempt={entries:[{}, {}, {}]};
  assert.equal(V.progressText(attempt,1),'Оценено 1 из 3');
  assert.equal(V.progressText({...attempt,finishedAt:123},3),'Вариант завершён · Оценено 3 из 3');
  assert.equal(V.progressText(null,0),'');
});
