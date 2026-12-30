const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm'),cp=require('node:child_process'),crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
function parser(){
 const c={window:{},console};
 for(const n of ['cards','trainer-live-data'])vm.runInNewContext(fs.readFileSync(path.join(root,'shared',n+'.js'),'utf8'),c);
 return c.window;
}
test('живая карточка не принимает адреса и атрибуты, которые выполняют код',()=>{
 const {unsafeAttribute}=parser().TrainerLiveData;
 for(const [name,value] of [
  ['href','javascript:x'],['href',' JavaScript:x'],['href','java\nscript:x'],['href','java\r\n\tscript\t:x'],['href','\u0001javascript:x'],['href','vb\nscript:x'],
  ['href','data:text/html,<b>'],['href','da\nta:text/html;base64,x'],['href','data:application/xhtml+xml,x'],['href','data:,x'],
  ['values','#a;javascript:x'],['onclick','x'],['ONERROR','x'],['srcdoc','x']
 ])assert.equal(unsafeAttribute(name,value),true,JSON.stringify([name,value]));
 for(const [name,value] of [
  ['href','https://example.org/a?b=1'],['href','../archive/#p=2'],['href','#A1'],['href','mailto:a@example.org'],['src','data:image/png;base64,x'],
  ['class','data'],['data-id','A1'],['alt','Данные: таблица'],['style','width:10px'],['value','']
 ])assert.equal(unsafeAttribute(name,value),false,JSON.stringify([name,value]));
});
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
   for(const name of ['bank.js','adapter.js']){
    const rel=subject+'/'+name,original=path.join(root,rel);
    if(fs.existsSync(original)){write(repo,rel,fs.readFileSync(original));write(site,rel,fs.readFileSync(original))}
   }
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
  const rawContext=vm.createContext({window:{}});
  vm.runInContext(bank,rawContext);vm.runInContext(fs.readFileSync(path.join(repo,'glossary/adapter.js'),'utf8'),rawContext);
  assert.equal(rawContext.window.fixtureResult,'Исходный термин');
  const next=TrainerLiveData.inspect(bank.replace('Исходный термин','Другой термин'),'glossary');
  assert.equal(TrainerLiveData.mapChanges(manifest.fields,next.list).length,1);
  const reversed=page.replace('<script src="bank.js"></script><script data-trainer-adapter src="adapter.js"></script>','<script data-trainer-adapter src="adapter.js"></script><script src="bank.js"></script>');
  write(repo,'glossary/index.html',reversed);
  git('add','.');git('-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','Reverse scripts');
  const badSite=site;fs.rmSync(site,{recursive:true,force:true});fs.mkdirSync(badSite,{recursive:true});
  for(const subject of Object.keys(StudyCards.banks))write(badSite,subject+'/index.html',fs.readFileSync(path.join(repo,subject,'index.html')));
  for(const subject of Object.keys(StudyCards.banks))for(const name of ['bank.js','adapter.js']){const rel=subject+'/'+name;if(fs.existsSync(path.join(repo,rel)))write(badSite,rel,fs.readFileSync(path.join(repo,rel)));}
  assert.throws(()=>cp.execFileSync('node',[path.join(root,'tools/build-live-trainers.cjs'),badSite,git('rev-parse','HEAD').toString().trim()],{cwd:repo,stdio:'pipe'}),err=>String(err.stderr).includes('bank.js must precede data-trainer-adapter'));

 }finally{fs.rmSync(temp,{recursive:true,force:true})}
});

test('migration parity catches missing or reordered fields, not just valid syntax',()=>{
 const {verifyMigration}=require('../tools/check-bank-migration.cjs');
 const bank='const ITEMS=[{id:"fixture",t:"Исходный термин",ru:"Определение"}];';
 verifyMigration('glossary','<script>'+bank+'</script>',bank);
 assert.throws(()=>verifyMigration('glossary',bank,bank.replace('ru:"Определение"','ru:"Другое"')),/changes card fields/);
 assert.throws(()=>verifyMigration('glossary',bank,'const ITEMS=[{id:"fixture",t:"Исходный термин"}];'),/changes card fields/);
});

test('migration parity also protects non-editable answer correctness and routing metadata',()=>{
 const {manifest,verifyMigration}=require('../tools/check-bank-migration.cjs');
 const cases=[
  ['java',/"correct"\s*:\s*true/,m=>m.replace('true','false')],
  ['mots',/("Т1"\s*,\s*)1(?=\s*,)/,(_,prefix)=>prefix+'14'],
  ['scilab',/(\bex\s*:\s*)1(?=\s*[,}])/,(_,prefix)=>prefix+'0']
 ];
 for(const [subject,pattern,replacement] of cases){
  const {StudyCards}=parser(),index=fs.readFileSync(path.join(root,subject,'index.html'),'utf8');
  const before=fs.readFileSync(path.join(root,StudyCards.sourcePath(subject,index)),'utf8'),after=before.replace(pattern,replacement);
  assert.notEqual(after,before,subject+' fixture');
  assert.equal(JSON.stringify(manifest(before,subject)),JSON.stringify(manifest(after,subject)),subject+' non-editable atom is intentionally absent from editor manifest');
  assert.throws(()=>verifyMigration(subject,before,after),/literal records or metadata/,subject);
 }
});
