// Run with CHROMIUM=/path/to/chromium node tests/trainer-variants-browser.test.cjs.
// Tests the actual git-archived /session/ projection, including the shared script and stylesheet.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs'),os=require('node:os'),cp=require('node:child_process'),{chromium}=require('playwright');
const repo=path.resolve(__dirname,'..'),temp=fs.mkdtempSync(path.join(os.tmpdir(),'variants-preview-'));
const site=path.join(temp,'site'),session=path.join(site,'session');
fs.mkdirSync(session,{recursive:true});
const revision=cp.execFileSync('git',['rev-parse','HEAD'],{cwd:repo,encoding:'utf8'}).trim();
const archive=path.join(temp,'session.tar');
cp.execFileSync('git',['archive','--output='+archive,revision],{cwd:repo});
cp.execFileSync('tar',['-xf',archive,'-C',session]);fs.unlinkSync(archive);
cp.execFileSync('node',['tools/build-live-trainers.cjs',session,revision],{cwd:repo,stdio:'inherit'});
fs.writeFileSync(path.join(session,'fixture.html'),`<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="shared/theme.css"><link rel="stylesheet" href="shared/trainer-variants.css">
<button id="new"></button><details id="code"><summary id="code-heading"></summary><form id="form"><input id="input"><button id="submit"></button></form></details>
<details open id="history"><summary id="heading"><span id="counter"></span></summary><div id="rows"></div></details><div id="status"></div><button id="close"></button><button id="complete"></button>
<script src="shared/escape.js"></script><script src="shared/storage.js"></script><script src="shared/dom.js"></script><script src="shared/labels.js"></script><script src="shared/trainer-assessment.js"></script><script src="shared/trainer-variants.js"></script><script src="shared/trainer-session.js"></script><script src="shared/trainer-grade-store.js"></script><script>
const store=TrainerVariants.create({slug:'fixture',resolveEntry:e=>true,codeFor:es=>es.map(e=>e.id).join('-')});
const render=()=>controls.render();
const session=TrainerSession.create({store,parseOptions:{resolveToken:id=>({kind:'p',id})},render});
const canonical=new Map();
const grades=TrainerGradeStore.create({read:k=>canonical.get(k),write:(k,value)=>{if(value===undefined)canonical.delete(k);else canonical.set(k,value);return true}});
const controls=TrainerVariants.mountControls({random:'new',codeForm:'form',codeInput:'input',codeButton:'submit',codeSummary:'code-heading',historySummary:'heading',historyCounter:'counter',historyHost:'rows',store,close:'close',complete:'complete',status:'status',
 onRandom:()=>session.start([{kind:'p',id:'1'}],{fresh:true,source:'random'}),onCode:raw=>session.parse(raw),onClose:()=>session.close(),onComplete:()=>session.complete(),historyOptions:{onDelete:id=>session.remove(id),onOpen:id=>session.open(id)}});
render();
</script>`);
const server=http.createServer((req,res)=>{
  const file=path.resolve(site,new URL(req.url,'http://127.0.0.1').pathname.replace(/^\//,''));
  if(!file.startsWith(site+'/')||!fs.existsSync(file)){res.writeHead(404);res.end();return}
  res.setHeader('content-type',({'.js':'application/javascript','.html':'text/html','.css':'text/css'}[path.extname(file)]||'application/octet-stream'));res.end(fs.readFileSync(file));
});
(async()=>{
  let browser;
  try{
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
    const p=await browser.newPage({viewport:{width:390,height:850}}),errors=[];
    p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
    await p.goto('http://127.0.0.1:'+server.address().port+'/session/fixture.html');
    await p.locator('#new').click();assert.equal(await p.locator('#counter').innerText(),'(1)');
    await p.locator('#close').click();assert.equal(await p.locator('#close').isVisible(),false);
    await p.locator('[data-ticket-resume]').click();assert.equal(await p.locator('#close').isVisible(),true);
    assert.equal(await p.evaluate(()=>{const saved=TrainerGradeStore.commitVariant(store,{applyCanonical:()=>grades.commit('1',2),rollbackCanonical:grades.rollback,change:a=>{a.results['p:1']={grade:2}}});render();return saved&&canonical.get('1')===2}),true);
    await p.locator('#complete').click();assert.match(await p.locator('#status').innerText(),/Вариант завершён/);
    await p.locator('[data-ticket-resume]').click();assert.equal(await p.locator('[data-ticket-resume]').innerText(),'Открыть');
    await p.locator('[data-ticket-delete]').click();assert.equal(await p.locator('#counter').innerText(),'(0)');
    assert.equal(await p.locator('#heading').innerText(),'История вариантов (0)');assert.equal(await p.locator('#rows .trainer-variant-history-local').innerText(),'История хранится только в этом браузере.');assert.equal(await p.locator('#rows p').last().innerText(),'Пока нет вариантов.');
    await p.locator('#code-heading').click();await p.locator('#input').fill('<IMG>');await p.locator('#submit').click();
    assert.equal(await p.locator('#rows img').count(),0);assert.equal(await p.locator('#rows code').innerText(),'<IMG>');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);assert.deepEqual(errors,[]);
    console.log('Projected shared controls: headless browser smoke passed');
  } finally {await browser?.close();server.close();fs.rmSync(temp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
