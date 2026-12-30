const test=require('node:test');
const assert=require('node:assert/strict');
const {create,same}=require('../shared/trainer-grade-store.js');
const {create:adapter}=require('../diffeq/grade-storage.js');
const EKEY='du-learning-v3',KEY='du-exam-trainer-v1';
function fixture(){
 const initial={events:{n:{key:'n',id:'B1',kind:'note',time:4,text:'memo'}},settings:{date:'2027-01-23',minutes:30},extra:'keep'};
 const initialMarks={B1:'clean',C2:'err','К1':'know',tab:2};
 const disk=new Map([[EKEY,JSON.stringify(initial)],[KEY,JSON.stringify(initialMarks)]]);
 const data=structuredClone(initial),markers=structuredClone(initialMarks);
 const storage={getItem:k=>disk.get(k)??null,setItem:(k,v)=>disk.set(k,v)};
 const grade=create(adapter({storage,eventKey:EKEY,markerKey:KEY,data,markers,same}));
 const mark=(id,key,gradeValue,marker)=>{
  const before=grade.snapshot(id),e={id,key,kind:'attempt',time:Date.now(),grade:gradeValue,dim:'problem',hints:0,mode:'practice'};
  return grade.commit(id,{attempts:{...before.attempts,[key]:e},marker:{present:true,value:marker}},{expected:before,meta:{eventKey:key}});
 };
 return {disk,storage,data,markers,grade,mark,initial,initialMarks};
}
test('legacy markers and settings stay byte-equivalent except the selected grade',()=>{
 const f=fixture(),r=f.mark('B1','a',1,'help');assert.ok(r);
 assert.equal(f.markers.B1,'help');assert.equal(f.data.events.a.grade,1);assert.deepEqual(f.data.events.n,f.initial.events.n);
 assert.deepEqual(f.data.settings,f.initial.settings);assert.equal(f.data.extra,'keep');assert.equal(f.markers.C2,'err');
 assert.equal(f.grade.undo(r),true);assert.deepEqual(JSON.parse(f.disk.get(EKEY)),f.initial);assert.deepEqual(JSON.parse(f.disk.get(KEY)),f.initialMarks);
});
test('undo cannot erase later grades from another route, while unrelated events survive',()=>{
 const f=fixture(),a=f.mark('B1','a',1,'help');assert.ok(a);
 assert.ok(f.mark('C2','b',2,'clean'));assert.equal(f.grade.undo(a),true);assert.equal(f.data.events.b.grade,2);
 const first=f.mark('B1','c',0,'err');assert.ok(first);assert.ok(f.mark('B1','d',2,'clean'));
 assert.equal(f.grade.undo(first),false);assert.equal(f.data.events.d.grade,2);
});
test('second key failure compensates event without overwriting existing notes or independent marks',()=>{
 const f=fixture(),write=f.storage.setItem;
 let fail=true;f.storage.setItem=(k,v)=>{if(k===KEY&&fail){fail=false;const current=JSON.parse(f.disk.get(EKEY));current.events.z={key:'z',id:'Q1',kind:'note',text:'other tab'};f.disk.set(EKEY,JSON.stringify(current));throw Error('quota')}write(k,v)};
 assert.equal(f.mark('B1','a',1,'help'),false);
 const journal=JSON.parse(f.disk.get(EKEY));assert.equal(journal.events.a,undefined);assert.equal(journal.events.z.text,'other tab');
 assert.deepEqual(JSON.parse(f.disk.get(KEY)),f.initialMarks);
});
test('stale projected grade refuses overwrite; malformed journal never overwritten',()=>{
 const f=fixture(),before=f.grade.snapshot('B1');assert.ok(f.mark('B1','a',1,'help'));
 assert.equal(f.grade.commit('B1',before,{expected:before}),false);
 f.disk.set(EKEY,'{broken');assert.equal(f.grade.commit('B1',before,{expected:before}),false);assert.equal(f.disk.get(EKEY),'{broken');
});
