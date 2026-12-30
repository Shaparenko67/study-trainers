const test=require('node:test'),assert=require('node:assert/strict');
const store=require('../shared/journal-store.js');
const facade=require('../shared/study.js');
const storage=(raw=null)=>({raw,getItem(k){assert.equal(k,'trainers-journal-v1');return this.raw},setItem(k,v){assert.equal(k,'trainers-journal-v1');this.raw=v}});
test('shared journal store preserves other subjects and canonical grading metadata',()=>{
 const s=storage(JSON.stringify({notes:{old:{scope:'other',text:'old',time:1}},drafts:{other:'draft'},motsRatings:{Z48:2},unknown:{x:1}}));
 const j=store.create({storage:()=>s,makeId:()=> 'new',now:()=>2});
 j.draft('scope','new draft');j.add('scope','mistake');j.mark('scope','new',true);
 const state=j.read();assert.deepEqual(state.motsRatings,{Z48:2});assert.deepEqual(state.unknown,{x:1});assert.equal(state.drafts.other,'draft');
 assert.equal(j.list(state,'scope')[0].closed,true);assert.equal(j.list(state,'scope')[0].text,'mistake');assert.equal(state.drafts.scope,undefined);
 j.mark('scope','new',false);assert.equal(j.list(j.read(),'scope').length,0);
});
test('bad journal data is not overwritten; storage exceptions propagate',()=>{
 const bad=storage('{');const j=store.create({storage:()=>bad});
 assert.throws(()=>j.draft('x','y'));assert.equal(bad.raw,'{');
 let s=storage();s.setItem=()=>{throw Error('quota')};assert.throws(()=>store.create({storage:()=>s}).add('x','y'),/quota/);
});
test('legacy subject markup retains exact interaction attributes',()=>{
 const notes=[{key:'one',time:0,text:'<&',closed:false}];
 const a=facade.journalMarkup(notes,{mode:'matan',scope:'p:A1',draft:'text'});
 assert.match(a,/data-note-save="p:A1"/);assert.match(a,/data-note-draft="p:A1"/);assert.match(a,/data-note-close="one"/);
 const b=facade.journalMarkup(notes,{mode:'diffeq'});assert.match(b,/u-notes enhance/);assert.match(b,/data-act="note-close" data-key="one"/);
 assert.equal(facade.intervals.length,6);assert.match(a,/&lt;&amp;/);
});
