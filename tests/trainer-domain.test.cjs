const test=require('node:test'),assert=require('node:assert/strict');
const Session=require('../shared/trainer-session.js'),Grades=require('../shared/trainer-grade-store.js'),Variants=require('../shared/trainer-variants.js');
const {execFileSync}=require('node:child_process'),path=require('node:path');
const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)}};
test('variant bundle reproducible from six independent source factories',()=>{
  assert.doesNotThrow(()=>execFileSync(process.execPath,[path.join(__dirname,'../tools/build-trainer-variants.cjs'),'--check']));
  const parser=require('../shared/variants/parser.js')();
  assert.deepEqual(parser.parse('N1',{resolveToken:id=>({kind:'p',id})}),Variants.parse('N1',{resolveToken:id=>({kind:'p',id})}));
});
test('session lifecycle callbacks, parse errors and restoration use original history',()=>{
  let n=0;const store=Variants.create({slug:'domain',storage:memory(),now:()=>1+n,uid:()=>String(++n),resolveEntry:()=>true,codeFor:e=>e.map(x=>x.id).join('-'),confirm:()=>true});
  const events=[],errors=[],before=[],after=[];
  const s=Session.create({store,parseOptions:{resolveToken:id=>id==='N1'||id==='N2'?{kind:'p',id}:null},render:x=>events.push(x),onError:(e,op)=>errors.push([e.message,op]),before:x=>before.push(x.operation),after:x=>after.push(x.operation)});
  assert.equal(s.parse('invalid'),false);assert.equal(events.length,0);assert.equal(errors[0][1],'parse');
  const first=s.parse('N1'),second=s.start([{kind:'p',id:'N2'}]);
  assert.equal(store.view.id,second.id);assert.equal(store.state.paused[0].id,first.id);
  assert.equal(s.open(first.id).id,first.id);assert.equal(s.close().id,first.id);assert.equal(store.view,null);
  assert.equal(s.parse('N1',{}, {preferredId:second.id}),false);
  assert.equal(s.restore(first.id).id,first.id);assert.equal(s.complete(),null);
  store.view.results['p:N1']={grade:2};assert.equal(store.save(),true);
  assert.equal(s.complete().id,first.id);assert.ok(store.view.finishedAt);
  const third=s.repeat(first.id);assert.notEqual(third.id,first.id);assert.equal(third.code,first.code);
  assert.ok(s.remove(third.id));assert.equal(s.restore(third.id),null);
  assert.deepEqual(events.map(x=>x.operation),after);
  assert.ok(before.includes('parse'));assert.equal(events.at(-1).view,null);
});
test('grade store preserves unrelated values and guards receipt-specific compensation',()=>{
  let doc={card:{grade:'ok',version:'old'},other:{unrelated:true}},fail=false;
  const g=Grades.create({read:k=>doc[k],write:(k,value,expected)=>{
    if(fail||!Grades.same(doc[k],expected))return false;
    if(value===undefined)delete doc[k];else doc[k]=value;return true;
  }});
  const first=g.commit('card',{version:'new',grade:'help'},{expected:{grade:'ok',version:'old'}});
  assert.equal(first.changed,true);assert.equal(g.commit('card',{grade:'bad'},{expected:first.before}),false);
  const second=g.commit('card',{grade:'bad',version:'newer'},{expected:first.after});
  assert.equal(g.rollback(first),false);assert.equal(doc.card.version,'newer');
  assert.equal(g.rollback(second),true);assert.equal(g.rollback(first),true);assert.deepEqual(doc.card,{grade:'ok',version:'old'});
  const added=g.commit('new',{grade:2});assert.equal(g.undo(added),true);assert.equal('new' in doc,false);
  fail=true;assert.equal(g.commit('card',{grade:1}),false);assert.deepEqual(doc.other,{unrelated:true});
  assert.equal(Grades.signature({b:{grade:1},a:{grade:2}},x=>x.grade===2),'[["a",{"grade":2}]]');
});
test('grade store variant compensation uses established transaction',()=>{
  const store=Variants.create({slug:'domain-compensation',storage:memory(),resolveEntry:()=>true,codeFor:e=>e[0].id,uid:()=> 'one'});
  store.start([{kind:'p',id:'N1'}]);const map=new Map(),g=Grades.create({read:k=>map.get(k),write:(k,v)=>{if(v===undefined)map.delete(k);else map.set(k,v);return true}});
  assert.equal(Grades.commitVariant(store,{applyCanonical:()=>g.commit('N1',2),rollbackCanonical:g.rollback,change:()=>false}),false);assert.equal(map.has('N1'),false);
  assert.equal(Grades.commitVariant(store,{applyCanonical:()=>g.commit('N1',2),rollbackCanonical:g.rollback,change:a=>{a.results['p:N1']={grade:2}}}),true);assert.equal(map.get('N1'),2);
});
