// CHROMIUM=/path/to/chromium node tests/trainer-template-browser.test.cjs
// A new trainer uses only the common modules and a tiny subject adapter.
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs'),{chromium}=require('playwright');
const repo=path.resolve(__dirname,'..');
const fixture=`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/shared/theme.css"><link rel="stylesheet" href="/shared/trainer-shell.css"><link rel="stylesheet" href="/shared/trainer-card.css"><link rel="stylesheet" href="/shared/trainer-assessment.css"><link rel="stylesheet" href="/shared/trainer-journal.css"><link rel="stylesheet" href="/shared/trainer-clipboard.css">
<script src="/shared/escape.js"></script><script src="/shared/storage.js"></script><script src="/shared/dom.js"></script><script src="/shared/labels.js"></script><script src="/shared/trainer-assessment.js"></script><script src="/shared/trainer-variants.js"></script><script src="/shared/trainer-shell.js"></script><script src="/shared/trainer-card.js"></script><script src="/shared/trainer-journal.js"></script><script src="/shared/trainer-clipboard.js"></script><script src="/shared/voice.js"></script><script src="/shared/journal-store.js"></script><script src="/shared/journal-view.js"></script><script src="/shared/study.js"></script>
<nav id="tabs"></nav><div class="trainer-overview-bar"><button id="picker">Свернуть</button></div><div id="variants"></div><article id="card"></article><div id="journal"></div>
<script>
const $=id=>document.getElementById(id);
const specs=[{id:'p',role:'practice',selected:true},{id:'v',role:'variants'}];
$('tabs').innerHTML=TrainerShell.tabs(specs);
const nav=TrainerShell.mount({nav:'#tabs',tabs:specs,pickerToggle:'#picker',hasPicker:role=>role==='practice',onSelect:(role,spec)=>[...$('tabs').children].forEach(b=>b.setAttribute('aria-selected',b.id===spec.id))});
const store=TrainerVariants.create({slug:'fixture',resolveEntry:()=>true,codeFor:es=>es.map(e=>e.id).join('-')});
const controls=TrainerShell.mountVariants('#variants',{settingsHTML:'<label>Вопросов <select id="count"><option>2</option></select></label>',codeHelp:'Код: <code>1-2</code>'},{
  store,onRandom:()=>{store.start([{kind:'p',id:'1'},{kind:'p',id:'2'}],{fresh:true});controls.render()},
  onCode:raw=>{store.start(store.parse(raw,{resolveToken:id=>({kind:'p',id})}).entries);controls.render()},
  onClose:()=>{store.close();controls.render()},onComplete:()=>{store.complete();controls.render()},
  historyOptions:{onOpen:id=>{store.open(id);controls.render()},onDelete:id=>{store.remove(id);controls.render()}}
});controls.render();
$('card').innerHTML='<div data-copy-section><div data-copy-heading>'+TrainerClipboard.button('condition')+'</div>Найти x <span class="katex"><annotation encoding="application/x-tex">x^2</annotation><span class="katex-html">render</span></span><pre>code();</pre></div>'+TrainerCard.fold('answer','<p>42</p>',{copy:true})+TrainerCard.fold('solution','<p>Решение <span class="katex"><annotation encoding="application/x-tex">x=1</annotation><span class="katex-html">render</span></span></p>',{copy:true})+TrainerAssessment.panel({actionsHTML:TrainerAssessment.buttons(g=>({attrs:{'data-grade':g}}))});
window.tracker=TrainerCard.watchHelp($('card'));
window.mountJournal=scope=>TrainerJournal.mount($('journal'),scope);
mountJournal('fixture:1');
</script>`;
const server=http.createServer((req,res)=>{
 if(req.url==='/'){res.writeHead(200,{'content-type':'text/html'}).end(fixture);return}
 const file=path.resolve(repo,decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1));
 if(!file.startsWith(repo+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404).end();return}
 res.writeHead(200,{'content-type':({'.js':'application/javascript','.css':'text/css'}[path.extname(file)]||'application/octet-stream')}).end(fs.readFileSync(file));
});
(async()=>{let b;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 b=await chromium.launch({executablePath:process.env.CHROMIUM,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 for(const width of [1280,390]){
  const context=await b.newContext({viewport:{width,height:850},permissions:['clipboard-read','clipboard-write']}),p=await context.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());await p.goto(base);
  assert.equal(await p.locator('#picker').isVisible(),true);await p.locator('#v').click();assert.equal(await p.locator('#picker').isVisible(),false);await p.locator('#p').click();assert.equal(await p.locator('#picker').isVisible(),true);
  await p.locator('#newticket').click();assert.equal(await p.locator('#ticket-finish').isDisabled(),true);const disabledStyle=await p.locator('#ticket-finish').evaluate(b=>{const s=getComputedStyle(b);return {opacity:Number(s.opacity),cursor:s.cursor,background:s.backgroundColor}});assert.ok(disabledStyle.opacity<1);assert.equal(disabledStyle.cursor,'not-allowed');if(process.env.TRAINER_TEMPLATE_SCREENSHOTS)await p.locator('.trainer-variant-header').screenshot({path:process.env.TRAINER_TEMPLATE_SCREENSHOTS+'/disabled-finish-'+width+'.png'});
  await p.evaluate(()=>{store.view.results['p:1']={grade:2};store.save();controls.render()});assert.equal(await p.locator('#ticket-finish').isDisabled(),true);
  await p.evaluate(()=>{store.view.results['p:2']={grade:1};store.save();controls.render()});assert.equal(await p.locator('#ticket-finish').isEnabled(),true);
  await p.locator('#ticket-finish').click();assert.equal(await p.locator('#ticket-progress').innerText(),'Вариант завершён · Оценено 2 из 2');await p.locator('#ticket-close').click();assert.equal(await p.locator('#ticket-close').isVisible(),false);
  assert.equal(await p.locator('#newticket').count(),1);assert.equal(await p.locator('#ticket-finish').count(),1);
  const journal=p.locator('#journal details[data-trainer-journal]');
  assert.equal(await journal.evaluate(e=>e.open),false);assert.match(await journal.locator('summary').innerText(),/\(0\)/);
  await journal.locator('summary').click();await journal.locator('textarea').fill('Контрольный пример');await journal.locator('[data-act=note-save]').click();
  assert.match(await journal.locator('summary').innerText(),/\(1\)/);
  await p.evaluate(()=>{document.querySelector('#journal').replaceChildren();mountJournal('fixture:1')});assert.equal(await journal.evaluate(e=>e.open),true);assert.match(await journal.locator('summary').innerText(),/\(1\)/);
  await p.evaluate(()=>{document.querySelector('#journal').replaceChildren();mountJournal('fixture:2')});assert.equal(await journal.evaluate(e=>e.open),false);assert.match(await journal.locator('summary').innerText(),/\(0\)/);
  const copy=async selector=>{await p.locator(selector).click();await p.locator(selector+'[data-copy-state=ok]').waitFor();return p.evaluate(async()=>{const out={};for(const item of await navigator.clipboard.read())for(const type of item.types)out[type]=await (await item.getType(type)).text();return out})};
  const condition=await copy('#card [data-copy-title="Условие"]');
  assert.match(condition['text/plain'],/Найти x/);assert.match(condition['text/plain'],/\$x\^2\$/);assert.match(condition['text/plain'],/code\(\);/);assert.match(condition['text/html'],/\$x\^2\$/);assert.doesNotMatch(condition['text/html'],/katex-html/);
  const solution=await copy('#card [data-copy-title="Разбор"]');assert.match(solution['text/plain'],/\$x=1\$/);assert.equal(await p.locator('[data-trainer-fold=solution]').evaluate(e=>e.open),false);assert.equal(await p.evaluate(()=>tracker.seen()),true);
  assert.equal(await p.locator('.trainer-assessment-button').count(),3);assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);assert.deepEqual(errors,[]);await context.close();
  console.log('Trainer template fixture: tabs, lifecycle, journal count+state, rich clipboard+help, assessment — '+width+'px');
 }
}finally{await b?.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1});
