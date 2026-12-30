// CHROMIUM=... KATEX_DIST=... CARD_SHOTS=... node tests/trainer-card-browser.test.cjs
// Test each real trainer at its Pages URL with a temporary guest profile.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),fs=require('node:fs');
const repo=path.resolve(__dirname,'..'),vendor=process.env.KATEX_DIST,shots=process.env.CARD_SHOTS;
const mime=f=>({'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.pdf':'application/pdf'}[path.extname(f)]||'application/octet-stream');
const server=http.createServer((req,res)=>{
 let rel=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).replace(/^\/study-trainers\/session\//,'');
 if(rel.endsWith('/')||!rel)rel+='index.html';
 const file=rel.startsWith('shared/vendor/katex-0.16.9/')&&vendor?path.join(vendor,rel.slice('shared/vendor/katex-0.16.9/'.length)):path.join(repo,rel);
 if(!fs.existsSync(file)||!fs.statSync(file).isFile()){res.writeHead(404);res.end();return}
 res.setHeader('content-type',mime(file));fs.createReadStream(file).pipe(res);
});
(async()=>{let b;try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const root='http://127.0.0.1:'+server.address().port+'/study-trainers/session/';
 b=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
 for(const width of [1280,390]){
  const ctx=await b.newContext({viewport:{width,height:900},colorScheme:'light'}),p=await ctx.newPage(),error=[];
  p.on('pageerror',e=>error.push(e.message));
  await p.route('**/*',async r=>{
    const u=new URL(r.request().url());if(u.hostname==='127.0.0.1')return r.continue();
    if(vendor&&u.pathname.includes('/katex@0.16.9/dist/')){
      const f=path.join(vendor,u.pathname.split('/katex@0.16.9/dist/')[1]);if(fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f,contentType:mime(f)});
    }return r.abort();
  });
  const go=async path=>{await p.goto(root+path,{waitUntil:'domcontentloaded'});await p.waitForFunction(()=>window.TrainerView?.ready===true);};
  const shot=async(card,name)=>{if(shots){fs.mkdirSync(shots,{recursive:true});await card.screenshot({path:path.join(shots,name+'-'+width+'.png')})}};
  const fold=(card,kind)=>card.locator('details[data-trainer-fold="'+kind+'"]').first();
  const open=async d=>{if(!await d.evaluate(e=>e.open))await d.locator(':scope > summary').click()};
  const compact=async(card,name)=>{
    const a=fold(card,'answer'),s=fold(card,'solution');await a.waitFor();await s.waitFor();
    assert.equal(await a.evaluate(e=>e.open),false,name+' fresh answer closed');
    assert.equal(await s.evaluate(e=>e.open),false,name+' fresh breakdown closed');
    assert.equal(await s.locator('.trainer-fold-body').first().isVisible(),false,name+' all controls hidden');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true,name+' no page overflow');
    assert.equal(await card.locator('.katex-error').count(),0,name+' valid math');
    await shot(card,name+'-compact');
    await open(a);assert.equal(await s.evaluate(e=>e.open),false,name+' separate answer');
    await a.locator(':scope > summary').click();await open(s);
    assert.equal(await a.evaluate(e=>e.open),false,name+' separate breakdown');
    assert.equal(await s.locator('.trainer-fold-body').first().isVisible(),true,name+' full breakdown visible');const gradeButtons=card.locator('[data-grade],[data-ticket-grade],[data-tgrade],[data-score],[data-manual-grade],[data-r]');const texts=await gradeButtons.allTextContents();assert.ok(texts.length>=2,name+' assessment available');assert.equal(await gradeButtons.evaluateAll(nodes=>nodes.every(n=>n.classList.contains('trainer-assessment-button'))),true,name+' shared module renders controls');assert.ok(texts.every(t=>['Самостоятельно','С подсказкой или разбором','Повторить'].includes(t.trim())),name+' consistent labels: '+texts.join('|'));assert.equal(await s.locator('button').filter({hasText:/Показать (все )?шаги?|Открыть все подсказки|Скрыть все шаги/}).count(),0,name+' no step control');
  };
  await go('matan/');
  await p.locator('[data-th="31"]').click();const mt=p.locator('#thcard');
  assert.equal(await fold(mt,'statement').evaluate(e=>e.open),false);assert.equal(await fold(mt,'proof').evaluate(e=>e.open),false);
  await shot(mt,'matan-theory');await open(fold(mt,'statement'));assert.equal(await fold(mt,'proof').evaluate(e=>e.open),false);
  await p.locator('[data-tab="practice"]').click();await p.locator('[data-p="A1"]').click();const mp=p.locator('#pcard');
  await compact(mp,'matan-practice');assert.ok(await mp.locator('.step').count()>1);assert.equal(await fold(mp,'solution').evaluate(e=>e.open),true);await shot(mp,'matan-breakdown');
  await go('matan/?ticket=I9-E8');await compact(p.locator('#tickets [data-ticket-card]').first(),'matan-variant');
  await go('diffeq/');await p.locator('#t3').click();const dt=p.locator('#prob3');
  assert.equal(await fold(dt,'statement').evaluate(e=>e.open),false);assert.equal(await fold(dt,'proof').evaluate(e=>e.open),false);
  await shot(dt,'diffeq-theory');await open(fold(dt,'statement'));assert.equal(await fold(dt,'proof').evaluate(e=>e.open),false);await shot(dt,'diffeq-theory-formulation');
  await p.locator('#t1').click();await compact(p.locator('#prob1'),'diffeq-practice');
  await go('diffeq/?ticket=E3-F5-T:K7');await compact(p.locator('#tickets [data-ticket-entry]').first(),'diffeq-variant');
  await go('mots/');await p.locator('#tabs button').filter({hasText:'Задачи'}).click();await p.locator('#search').fill('40');const m=p.locator('#view article');await compact(m,'mots-practice');
  assert.equal(await fold(m,'hint').evaluate(e=>e.open),false);assert.ok(await fold(m,'solution').locator('.work').count()>0);await shot(m,'mots-breakdown');
  await go('mots/?ticket=Z40');await compact(p.locator('#paper article').first(),'mots-variant');
  await go('electrical/');await p.locator('#tiles button[data-id="19"]').click();const ep=p.locator('#task');await compact(ep,'electrical-practice');assert.ok(await ep.locator('#steps .step').count()>1);assert.equal(await ep.locator('.ee-card-meta a').filter({hasText:'Шпаргалка'}).count(),1);await shot(ep,'electrical-breakdown');await ep.locator('[data-manual-grade="2"]').click();assert.equal(await ep.locator('#practice-grade-status').textContent(),'Оценка: Самостоятельно');assert.equal(await ep.locator('#feedback').textContent(),'');assert.equal(await ep.locator('#practice-undo').textContent(),'Отменить оценку');assert.ok(await ep.locator('#practice-rating #practice-grade-status').count());await ep.locator('#practice-undo').click();assert.equal(await ep.locator('#practice-grade-status').textContent(),'Не оценено');
  await go('electrical/?ticket=N48');await compact(p.locator('#mcard-19'),'electrical-variant');const ecard=p.locator('#mcard-19');await ecard.locator('[data-ticket-grade="2"]').click();assert.equal(await ecard.locator('.mfeedback').textContent(),'Оценка: Самостоятельно');assert.equal(await ecard.locator('[data-ticket-undo]').textContent(),'Отменить оценку');assert.ok(await ecard.locator('.trainer-assessment-panel .mfeedback').count());await ecard.locator('[data-ticket-undo]').click();assert.equal(await ecard.locator('.mfeedback').textContent(),'Не оценено');
  await go('scilab/');await p.locator('#t2').click();await compact(p.locator('#tkcard'),'scilab-practice');
  await go('scilab/?ticket=B1-G2');await compact(p.locator('#tt'),'scilab-variant');
  assert.deepEqual(error,[],width+' page errors');await ctx.close();
  console.log('Compact card parity, all five trainers: '+width+'px');
 }
}finally{await b?.close();server.close()}})().catch(e=>{console.error(e);process.exitCode=1});
