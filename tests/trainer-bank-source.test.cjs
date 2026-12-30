const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
function parser(){
 const c={window:{},console};
 for(const n of ['cards','trainer-live-data'])vm.runInNewContext(fs.readFileSync(path.join(root,'shared',n+'.js'),'utf8'),c);
 return c.window;
}
test('external bank builds through actual live projection without executing remote code',async()=>{
 const {StudyCards,TrainerLiveData}=parser();
 const temp=fs.mkdtempSync(path.join(os.tmpdir(),'trainer-bank-source-')),repo=path.join(temp,'repo'),site=path.join(temp,'site/session');
 try{
  fs.mkdirSync(repo);fs.mkdirSync(site,{recursive:true});
  const write=(dir,rel,data)=>{const f=path.join(dir,rel);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,data)};
  for(const name of ['shared/cards.js','shared/trainer-live-data.js'])write(repo,name,fs.readFileSync(path.join(root,name)));
  for(const subject of Object.keys(StudyCards.banks)){
   const file=subject+'/index.html',data=fs.readFileSync(path.join(root,file));
   write(repo,file,data);write(site,file,data);
  }
  const bank='const ITEMS=[{id:"fixture",t:"Исходный термин",ru:"Определение"}];';
  const page='<!doctype html><html><head><meta name="trainer-card-source" content="bank.js"></head><body><script src="bank.js"></script><script data-trainer-adapter src="adapter.js"></script></body></html>';
  for(const dir of [repo,site]){write(dir,'glossary/index.html',page);write(dir,'glossary/bank.js',bank);write(dir,'glossary/adapter.js','window.fixtureResult=ITEMS[0].t;')}
  const git=(...args)=>cp.execFileSync('git',args,{cwd:repo,stdio:['ignore','pipe','pipe']});
  git('init','-q');git('-c','user.name=fixture','-c','user.email=fixture@example.invalid','add','.');git('-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','Fixture');
  const revision=git('rev-parse','HEAD').toString().trim();
  cp.execFileSync('node',[path.join(root,'tools/build-live-trainers.cjs'),site,revision],{cwd:repo});
  const built=fs.readFileSync(path.join(site,'glossary/index.html'),'utf8');
  assert.match(built,/data-source-path="glossary\/bank.js"/);assert.doesNotMatch(built,/<script src="bank.js"/);assert.doesNotMatch(built,/<script data-trainer-adapter src="adapter.js"/);
  const manifest=JSON.parse(fs.readFileSync(path.join(site,'glossary','trainer-live.'+revision+'.json'),'utf8'));
  assert.equal(manifest.path,'glossary/bank.js');assert.equal(manifest.source,crypto.createHash('sha256').update(bank).digest('hex'));
  // Show that preparation precedes bank literal evaluation, and edits map by field instead of code.
  const titleIndex=manifest.fields.findIndex(f=>f.val==='Исходный термин');assert.ok(titleIndex>=0);
  let prepared=false;
  const sandbox={window:{TrainerLive:{prepare:async()=>{prepared=true},value:(i,v)=>{assert.ok(prepared);return i===titleIndex?'Новый термин':v},marker:(_,__,v)=>v,raw:()=>String.raw}}};
  const main=[...built.matchAll(/<script nonce="[^"]+">([\s\S]*?)<\/script>/g)].find(m=>m[1].includes('fixtureResult'));
  assert.ok(main);await vm.runInNewContext(main[1],sandbox);assert.equal(sandbox.window.fixtureResult,'Новый термин');
  const next=TrainerLiveData.inspect(bank.replace('Исходный термин','Другой термин'),'glossary');
  assert.equal(TrainerLiveData.mapChanges(manifest.fields,next.list).length,1);
 }finally{fs.rmSync(temp,{recursive:true,force:true})}
});

test('migration parity catches missing or reordered fields, not just valid syntax',()=>{
 const {verifyMigration}=require('../tools/check-bank-migration.cjs');
 const bank='const ITEMS=[{id:"fixture",t:"Исходный термин",ru:"Определение"}];';
 verifyMigration('glossary','<script>'+bank+'</script>',bank);
 assert.throws(()=>verifyMigration('glossary',bank,bank.replace('ru:"Определение"','ru:"Другое"')),/changes card fields/);
 assert.throws(()=>verifyMigration('glossary',bank,'const ITEMS=[{id:"fixture",t:"Исходный термин"}];'),/changes card fields/);
});
