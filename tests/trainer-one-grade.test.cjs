// Ordinary cards: one attempt per opening, and undo returns the previous grade.
// Runs the grade functions cut from the real pages on a fake storage and clock, without a browser.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const TrainerGradeStore=require('../shared/trainer-grade-store.js'),TrainerAssessment=require('../shared/trainer-assessment.js'),TrainerShared=require('../shared/study.js'),TrainerStorage=require('../shared/storage.js');
const TrainerDiffeqStorage=require('../diffeq/grade-storage.js');
const DAY=86400000;
const page=name=>fs.readFileSync(path.join(__dirname,'..',name,'index.html'),'utf8').replace(/\r\n/g,'\n');
function cut(source,from,to){const start=source.indexOf(from),end=source.indexOf(to,start);assert.ok(start>=0&&end>start,'missing code: '+from);return source.slice(start,end)}
function run(scope,body){return new Function(...Object.keys(scope),body)(...Object.values(scope))}
function environment(){
 const disk=new Map(),env={disk,time:0,failAt:0};
 env.trainerStorage={getItem:k=>disk.get(k)??null,setItem:(k,v)=>{if(env.failAt&&--env.failAt===0)throw Error('quota');disk.set(k,v)}};
 env.Date={now:()=>env.time};env.saved=()=>Object.fromEntries([...disk].map(([k,v])=>[k,JSON.parse(v)]));return env;
}
function matan(env){
 const {trainerStorage,Date}=env;
 const ticketStore={view:null},progressStore=TrainerStorage.guarded('matan',{env:{localStorage:trainerStorage}});
 return run({TrainerGradeStore,TrainerAssessment,TrainerShared,trainerStorage,progressStore,ticketStore,Date},`
  const KEY='matan',T=[],mode=()=>'proof',fresh=()=>({revision:6,th:{},p:{},mode:{}}),progress=()=>{},renderThMap=progress,renderPMap=progress,redrawKeepingJournal=progress;
  let S=fresh(),graded=new Set(),unsavedDrafts=new Map();${cut(page('matan'),'const INTERVALS=TrainerShared.intervals;','function chunks(')}
  const key='p:A1:problem';
  return {open(){graded=new Set()},grade:(g,hints=0)=>Boolean(rateCard('p','A1','problem',g,hints)),undo:undoMatanGrade,
   attempts:()=>Object.values(study().attempts).filter(a=>a.key===key).map(a=>[a.grade,a.hints]),
   inVariant(){ticketStore.view={results:{x:{attemptId:lastGradeUndo.meta.attemptId}}}},offersUndo:()=>undoGradeHTML('p','A1')!=='',
   plan(){const {level,due,last}=stats(key);return {level,due,last:last&&[last.grade,last.time],mark:S.p.A1}},
   otherTab(){const next=JSON.parse(trainerStorage.getItem(KEY));next.study.attempts.other={key,time:Date.now()+1,grade:0,hints:0};next.p.A1='bad';trainerStorage.setItem(KEY,JSON.stringify(next))}};`);
}
function diffeq(env){
 const {trainerStorage,Date}=env,source=page('diffeq'),data={events:{}},markers={};let n=0;
 const gradeStore=TrainerGradeStore.create(TrainerDiffeqStorage.create({storage:trainerStorage,eventKey:'events',markerKey:'marks',data,markers,same:TrainerGradeStore.same}));
 return run({TrainerAssessment,TrainerShared,TrainerStorage,gradeStore,trainerStorage,Date,data,markers,uid:()=>'e'+(++n)},`
  const grid=()=>{},refreshDashboard=grid;let given=null;
  ${cut(source,'let lastGradeUndo=null;','function theoremDim(')}
  const all=()=>history('B1','attempt');
  return {open(){given=null},undo(){const ok=undoDUGrade('B1');if(ok)given=null;return ok},
   grade(g,hints=0){const receipt=rememberGrade('B1',{dim:'problem',grade:g,hints:TrainerAssessment.manualHints(g,hints),mode:'practice'},{after:['err','help','clean'][g]},given);if(receipt)given=receipt;return Boolean(receipt)},
   attempts:()=>all().map(a=>[a.grade,a.hints]),
   plan(){const {stage,due,streak,delayed,last}=stats('B1','problem');return {stage,due,streak,delayed,last:last&&[last.grade,last.time],mark:markers.B1}},
   otherTab(){const next=JSON.parse(trainerStorage.getItem('events'));next.events.other={key:'other',kind:'attempt',id:'B1',time:Date.now()+1,dim:'problem',grade:0,hints:0,mode:'practice'};trainerStorage.setItem('events',JSON.stringify(next))}};`);
}
for(const [name,create,writes] of [['matan',matan,1],['diffeq',diffeq,2]]){
 test(name+': only the last grade of an opening counts for repetition',()=>{
  const env=environment(),card=create(env),plain=environment(),reference=create(plain);
  for(const [day,grades] of [[1,[0,1,2]],[3,[2,0,2]],[8,[1,2]],[20,[2,1]],[21,[0,2]]]){
   env.time=plain.time=day*DAY;card.open();reference.open();
   for(const g of grades)assert.equal(card.grade(g,1),true);
   assert.equal(reference.grade(grades.at(-1),1),true);
   assert.deepEqual(card.plan(),reference.plan(),'day '+day);assert.deepEqual(card.attempts(),reference.attempts(),'day '+day);
  }
  assert.deepEqual(card.attempts(),[[2,0],[2,0],[2,0],[1,1],[2,0]]);
 });
 test(name+': undo after a replacement returns the state before the opening',()=>{
  const env=environment(),card=create(env);env.time=DAY;
  assert.equal(card.grade(0),true);assert.equal(card.grade(2),true);assert.equal(card.undo(),true);assert.deepEqual(card.attempts(),[]);assert.equal(card.plan().mark,undefined);
  assert.equal(card.undo(),false);
  assert.equal(card.grade(1),true);const before=env.saved(),plan=card.plan();
  env.time=2*DAY;card.open();for(const g of [2,0,2])assert.equal(card.grade(g),true);assert.equal(card.attempts().length,2);
  assert.equal(card.undo(),true);assert.deepEqual(env.saved(),before);assert.deepEqual(card.plan(),plan);
 });
 test(name+': a newer attempt from another tab is neither replaced nor undone',()=>{
  const env=environment(),card=create(env);env.time=DAY;
  assert.equal(card.grade(2),true);card.otherTab();const newer=env.saved();
  assert.equal(card.grade(1),false);assert.deepEqual(env.saved(),newer);
  assert.equal(card.undo(),false);assert.deepEqual(env.saved(),newer);
  card.open();env.time=2*DAY;assert.equal(card.grade(1),true);assert.deepEqual(card.attempts().map(a=>a[0]),[2,0,1]);
 });
 test(name+': a failed replacement keeps the current grade and its undo',()=>{
  const env=environment(),card=create(env);env.time=DAY;
  assert.equal(card.grade(1),true);card.open();env.time=2*DAY;const first=env.saved();
  assert.equal(card.grade(2),true);const saved=env.saved();
  for(let n=1;n<=writes;n++){env.failAt=n;assert.equal(card.grade(0),false);assert.equal(env.failAt,0);assert.deepEqual(env.saved(),saved)}
  assert.equal(card.grade(0),true);assert.deepEqual(card.attempts().map(a=>a[0]),[1,0]);
  env.failAt=writes;assert.equal(card.grade(2),false);assert.equal(card.undo(),true);assert.deepEqual(env.saved(),first);
 });
}
test('matan: a grade given in a variant is not undone from the ordinary card',()=>{
 const env=environment(),card=matan(env);
 card.grade(2);assert.equal(card.offersUndo(),true);card.inVariant();const saved=env.saved();
 assert.equal(card.offersUndo(),false);assert.equal(card.undo(),false);assert.deepEqual(env.saved(),saved);
});
function electrical(env){
 const source=page('electrical');
 const eventsKey='__gradeEvents',progressStore=TrainerStorage.guarded('ee',{valid:TrainerStorage.shape(eventsKey),env:{localStorage:env.trainerStorage}});
 return run({TrainerGradeStore,TrainerShared,eventsKey,progressStore},`
  const key='ee',t={id:19},stats=()=>{},tiles=stats;let progress={},storage=true;
  ${cut(source,'function readProgress(){','function stats(){')}${cut(source,'let refreshPracticeGrade=()=>{};','function resetFieldMarks(')}
  readProgress();refreshGrades();
  return {grade:(status,explicit=true)=>Boolean(markPractice(t,status,explicit)),canUndo:()=>canUndoPractice(t),
   undo(){const ok=canUndoPractice(t)&&rollbackGrade(practiceUndo);if(ok)practiceUndo=null;return ok}};`);
}
test('electrical: undo returns the previous grade and leaves other cards alone',()=>{
 const env=environment();env.disk.set('ee',JSON.stringify({19:'guided',20:'ok'}));
 const card=electrical(env),grade=()=>env.saved().ee['19'],before=env.saved();
 assert.equal(card.canUndo(),false);
 card.grade('ok');assert.equal(card.canUndo(),true);assert.equal(card.undo(),true);assert.deepEqual(env.saved(),before);assert.equal(card.canUndo(),false);
 card.grade('bad');card.grade('ok');card.undo();assert.equal(grade(),'bad');assert.equal(card.canUndo(),false);
 card.grade('ok');card.grade('ok');card.undo();assert.equal(grade(),'bad');
 card.grade('bad');assert.equal(card.canUndo(),false,'the same grade gives nothing to return');
 card.grade('ok');card.grade('guided',false);assert.equal(grade(),'ok');card.undo();assert.equal(grade(),'bad','a check does not lower the grade or lose undo');
 card.grade('ok');assert.equal(electrical(env).canUndo(),false,'no undo after a reload');
 assert.equal(env.saved().ee['20'],'ok');
});
test('electrical: undo of the first grade clears it, a newer grade from another tab survives',()=>{
 const env=environment(),card=electrical(env);
 card.grade('bad');assert.equal(card.undo(),true);assert.deepEqual(env.saved().ee,{});
 card.grade('bad');electrical(env).grade('bad');const newer=env.saved();
 assert.equal(card.undo(),false);assert.deepEqual(env.saved(),newer);assert.equal(card.canUndo(),false);
});
