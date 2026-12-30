// Real-browser regression. Requires playwright and Katex dist (KATEX_DIST optional).
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const root = process.env.TRAINER_ROOT ? path.resolve(process.env.TRAINER_ROOT) : path.resolve(__dirname, '..');
const mime = f => ({'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.woff2':'font/woff2','.pdf':'application/pdf'}[path.extname(f)] || 'application/octet-stream');
const server = http.createServer((req,res)=>{
  const pathname = new URL(req.url,'http://127.0.0.1').pathname;
  let file = path.resolve(root, pathname.replace(/^\/study-trainers\/session\//,''));
  if (pathname.endsWith('/')) file = path.join(file,'index.html');
  if (!file.startsWith(root+path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {res.writeHead(404);res.end();return;}
  res.writeHead(200,{'content-type':mime(file),'cache-control':'no-store'});res.end(fs.readFileSync(file));
});
(async()=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base=`http://127.0.0.1:${server.address().port}/study-trainers/session/electrical/`;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM || undefined,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
    const page=await browser.newPage({viewport:{width:390,height:850}}),errors=[];
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.hostname==='127.0.0.1')return r.continue();
      if(u.pathname.includes('/katex@0.16.9/dist/')){
        if(process.env.KATEX_DIST){const f=path.join(process.env.KATEX_DIST,u.pathname.split('/katex@0.16.9/dist/')[1]);if(fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f,contentType:mime(f)});}
        return r.continue();
      }
      return r.abort();
    });
    const history=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('trainer-ticket-history-v1:electrical')));
    const progress=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('ee-exam-trainer-v1')||'{}'));
    const ids=()=>page.locator('#mockbody .ticket-card').evaluateAll(nodes=>nodes.map(n=>n.id.slice(6)));
    const code=page.locator('#ticket-code-disclosure');
    const setCode=async value=>{if(!await code.evaluate(e=>e.open))await code.locator('summary').click();await page.locator('#ticket-code').fill(value);await page.locator('#ticket-code').press('Enter')};
    await page.goto(base+'?ticket=1-59');await page.locator('#mockbody .ticket-card').first().waitFor();
    assert.deepEqual(await ids(),['1','59']);assert.equal(await code.evaluate(e=>e.open),false);
    const timer=page.locator('#ticket-timer-toggle'),clock=page.locator('#clock');
    assert.equal(await timer.textContent(),'Запустить таймер');assert.equal(await clock.textContent(),'Таймер не запущен');await page.waitForTimeout(1100);assert.equal(await clock.textContent(),'Таймер не запущен');assert.equal((await history()).active.timerStarted,false);
    await timer.click();assert.equal(await timer.textContent(),'Пауза');await page.waitForTimeout(1200);await timer.click();assert.equal(await timer.textContent(),'Продолжить таймер');assert.match(await clock.textContent(),/пауза/);const elapsed=(await history()).active.timerElapsedMs;assert.ok(elapsed>=1000);await page.waitForTimeout(1100);assert.equal((await history()).active.timerElapsedMs,elapsed);
    await timer.click();await page.waitForTimeout(1200);await page.reload();await page.locator('#mcard-59').waitFor();assert.equal(await timer.textContent(),'Продолжить таймер');assert.match(await clock.textContent(),/пауза/);const resumedElapsed=(await history()).active.timerElapsedMs;assert.ok(resumedElapsed>=elapsed+1000);await page.waitForTimeout(1100);assert.equal((await history()).active.timerElapsedMs,resumedElapsed);
    await timer.click();await page.waitForTimeout(1100);await page.locator('[data-tab=practice]').click();await page.locator('[data-tab=mock]').click();assert.equal(await timer.textContent(),'Продолжить таймер');assert.match(await clock.textContent(),/пауза/);
    assert.equal(await page.locator('#ticket-code').isVisible(),false);assert.equal((await history()).completed.length,0);assert.deepEqual(await progress(),{});
    const first=page.locator('#mcard-1');assert.equal(await first.locator('.ticket-answer').first().evaluate(e=>e.open),false);
    assert.equal(await page.locator('#finishMock').isEnabled(),false);
    const fields=first.locator('.fields input');for(const [i,v] of ['8.5','-2.1666666667','0.75','1.4166666667'].entries())await fields.nth(i).fill(v);
    await first.locator('[data-ticket-check]').click();assert.equal((await history()).active.results['p:1'].grade,2);assert.equal((await progress())['1'],'ok');
    // Real journal entry is available on the same canonical task, no extra scope.
    await first.locator('.ticket-journal>summary').click();await first.locator('.trainer-journal textarea').fill('Контрольный тест: знак тока');await first.locator('[data-act=note-save]').click();
    await page.locator('[data-tab=practice]').click();await page.locator('#tiles button[data-id="1"]').click();assert.equal(await page.locator('#task h3').textContent(),await first.locator('h3').textContent());assert.equal(await page.locator('#task .schematic').innerHTML(),await first.locator('.schematic').innerHTML());assert.equal(await page.locator('#task .ee-condition').innerHTML(),await first.locator('.ee-condition').innerHTML());assert.equal(await page.locator('#practice-answer').evaluate(n=>n.open),false);await page.locator('#practice-answer summary').click();assert.equal(await page.locator('#practice-answer .formula').innerHTML(),await first.locator('.ticket-answer').first().locator('.formula').innerHTML());await page.locator('#task #show').click();const ordinarySteps=await page.locator('#task #steps .step').evaluateAll(nodes=>nodes.map(n=>n.innerHTML));await page.locator('[data-tab=mock]').click();await first.locator('.ticket-answer').last().locator('summary').click();assert.deepEqual(await first.locator('.ticket-answer').last().locator('.step').evaluateAll(nodes=>nodes.map(n=>n.innerHTML)),ordinarySteps);await page.locator('[data-tab=practice]').click();assert.match(await page.locator('#task .trainer-journal').innerText(),/Контрольный тест: знак тока/);await page.locator('[data-tab=mock]').click();
    await setCode('59,61');assert.deepEqual(await ids(),['59','61']);assert.equal(await clock.textContent(),'Таймер не запущен');let h=await history();assert.equal(h.paused[0].code,'1-59');assert.equal(h.paused[0].results['p:1'].grade,2);
    const bad=page.locator('#ticket-code-error');await setCode('59-59');assert.match(await bad.innerText(),/повторяться/);assert.deepEqual(await ids(),['59','61']);await setCode('T:59');assert.match(await bad.innerText(),/Неизвестный/);await setCode('999');assert.match(await bad.innerText(),/Неизвестный/);
    await setCode('1 59');assert.deepEqual(await ids(),['1','59']);assert.equal(await timer.textContent(),'Продолжить таймер');assert.equal((await history()).active.results['p:1'].grade,2);assert.equal(await fields.nth(1).inputValue(),'-2.1666666667');
    const second=page.locator('#mcard-59');await second.locator('[data-ticket-hint]').click();assert.equal(await second.locator('.ticket-hints .step').count(),1);await second.locator('.ticket-answer').last().locator('summary').click();assert.ok(await second.locator('.katex').count()>0);assert.equal(await second.locator('.katex-error').count(),0);await second.locator('[data-ticket-grade="1"]').click();assert.equal((await progress())['59'],'guided');assert.equal((await history()).active.results['p:59'].grade,1);
    assert.equal(await page.locator('#finishMock').isEnabled(),true);assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2));
    await page.reload();await page.locator('#mcard-59').waitFor();assert.equal((await history()).active.results['p:59'].grade,1);assert.equal(await page.locator('#finishMock').isEnabled(),true);
    await page.locator('#finishMock').click();h=await history();assert.equal(h.active,null);assert.equal(h.completed.length,1);assert.equal(h.completed[0].code,'1-59');assert.ok(h.completed[0].finishedAt);assert.match(await page.locator('#mockresult').innerText(),/Вариант завершён/);assert.equal(await page.locator('#finishMock').isEnabled(),false);
    await page.setViewportSize({width:1250,height:850});await page.goto(base+'?ticket=59-61');await page.locator('#mcard-61').waitFor();assert.equal((await history()).active.code,'59-61');assert.equal((await history()).completed.length,1);assert.equal(await code.evaluate(e=>e.open),false);
    await page.locator('#newMock').click();assert.equal((await ids()).length,5);assert.equal(await timer.textContent(),'Пауза');assert.equal((await history()).active.timerStarted,true);assert.equal(new Set(await ids()).size,5);assert.ok((await ids()).every(id=>Number(id)>=77));assert.equal((await history()).paused[0].code,'59-61');assert.equal((await history()).completed.length,1);
    await page.locator('#ticket-history summary').click();const historyList=page.locator('#ticket-history-list');assert.match(await historyList.innerText(),/1-59/);await historyList.locator('.ticket-history-entry').filter({hasText:'1-59'}).getByRole('button',{name:'Посмотреть'}).click();assert.deepEqual(await ids(),['1','59']);assert.equal(await page.locator('#mcard-59 [data-ticket-grade="0"]').isEnabled(),false);
    // Reopening completed result is read-only and does not overwrite card grades or history.
    assert.equal((await history()).completed.length,1);assert.equal((await progress())['1'],'ok');assert.equal((await progress())['59'],'guided');
    for(const input of ['14','2-8-15','59-61-63-67-73','58-60-65-70-72']){await page.goto(base+'?ticket='+input);await page.locator('#mockbody .ticket-card').first().waitFor();assert.deepEqual(await ids(),input.split('-'));assert.equal(await code.evaluate(e=>e.open),false);assert.equal(await timer.textContent(),'Запустить таймер');assert.equal(await clock.textContent(),'Таймер не запущен')}
    await page.goto(base+'?ticket='+encodeURIComponent('<img src=x onerror=alert(1)>'));await page.locator('#ticket-code-error').waitFor();assert.equal((await ids()).length,0);assert.equal((await history()).active.code,'58-60-65-70-72');
    const thirty=Array.from({length:30},(_,i)=>String(i+1));await setCode(thirty.join('-'));assert.deepEqual(await ids(),thirty);
    // All original conditions retain their literal text while electrical symbols, expressions and units are rendered in KaTeX.
    const source=fs.readFileSync(path.resolve(__dirname,'../electrical/index.html'),'utf8'),bank=JSON.parse(source.match(/const BANK=(\[.*\]);/)[1]);
    await page.setViewportSize({width:390,height:850});await page.locator('[data-tab=practice]').click();
    const all=await page.evaluate(ids=>ids.map(id=>{
      document.querySelector('#tiles button[data-id="'+id+'"]').click();
      const task=document.querySelector('#task'),condition=task.querySelector('.ee-condition'),copy=condition.cloneNode(true);
      copy.querySelectorAll('.ee-inline-math').forEach(n=>n.replaceWith(document.createTextNode(n.dataset.source)));
      const givens=[...condition.querySelectorAll('.ee-given-values li')].map(n=>({name:n.dataset.variable,value:n.dataset.value,unit:n.dataset.unit}));const source=condition.querySelector('a[data-scan-pdf]');
      const expressions=[...condition.querySelectorAll('.ee-inline-math')].map(n=>({raw:n.dataset.source,tex:n.querySelector('annotation')?.textContent}));
      task.querySelector('#show').click();return {id,source:condition.dataset.source,sourceURL:source?.href,givens,target:copy.querySelector('.ee-find-context').textContent,conditionText:copy.textContent,expressions,errors:task.querySelectorAll('.katex-error').length,overflow:document.documentElement.scrollWidth>innerWidth+2,steps:task.querySelectorAll('#steps .ee-inline-math').length};
    }),bank.map(t=>t.id));
    assert.equal(all.length,96);for(const t of all){assert.equal(t.source,bank.find(b=>b.id===t.id).desc,'condition '+t.id);assert.ok(t.givens.length,'no given values '+t.id);assert.ok(t.target&&t.target.trim(),'missing target '+t.id);if(t.id>=77){assert.equal(new URL(t.sourceURL).hash,'#page='+bank.find(b=>b.id===t.id).sourcePage);assert.match(decodeURIComponent(new URL(t.sourceURL).pathname),/#Материал для подготовки к защитам 2026/)}assert.ok(t.expressions.length,'no inline math for '+t.id);assert.ok(t.expressions.every(x=>x.tex),'unrendered inline math '+t.id);assert.equal(t.errors,0,'KaTeX errors '+t.id);assert.equal(t.overflow,false,'mobile overflow '+t.id)}
    const expr19=all.find(t=>t.id===19).expressions;assert.ok(expr19.some(x=>x.raw==='Eэкв = Uab'&&x.tex.includes('E_{\\text{экв}}=U_{ab}')));assert.ok(expr19.some(x=>x.raw==='R3'&&x.tex==='R_{3}'));assert.ok(all.find(t=>t.id===19).steps>0);
    const expr68=all.find(t=>t.id===68).expressions;assert.ok(expr68.some(x=>x.raw.replace(/\s/g,'').includes('Uₘ=20√2В')&&x.tex.includes('U_{m}=20\\sqrt{2}')));assert.ok(expr68.some(x=>x.raw==='-45°'&&x.tex.includes('^{\\circ}')));
    const values=id=>Object.fromEntries(all.find(t=>t.id===id).givens.map(v=>[v.name,[v.value,v.unit]]));
    assert.deepEqual(values(19),{R1:['8','Ом'],R2:['7','Ом'],R3:['5','Ом'],E1:['12','В'],E2:['12','В']});assert.deepEqual(values(30),{R:['5','Ом'],XL:['7','Ом'],XC:['12','Ом'],U:['25∠0°','В']});assert.deepEqual(values(68)['Uₘ'],['20√2','В']);assert.ok(!('C' in values(73)),'required capacitance not given');assert.deepEqual(values(72).U,['100','В']);assert.deepEqual(values(72).I,['2','А']);assert.match(all.find(t=>t.id===72).conditionText,/опережает напряжение/);assert.match(all.find(t=>t.id===19).target,/без R3/);assert.match(all.find(t=>t.id===19).target,/после подключения/);assert.doesNotMatch(all.find(t=>t.id===19).conditionText,/R3 — нагрузка/);assert.doesNotMatch(all.find(t=>t.id===25).conditionText,/замени перемычкой/);assert.doesNotMatch(all.find(t=>t.id===65).conditionText,/заменяй перемычкой/);assert.ok(all.find(t=>t.id===19).expressions.some(x=>x.tex.includes('[\\text{Ом}]')));
    await page.setViewportSize({width:1250,height:850});await page.goto(base+'?ticket=19-68');await page.locator('#mcard-19').waitFor();assert.ok(await page.locator('#mcard-19 .ee-condition .ee-inline-math').count()>0);assert.ok(await page.locator('#mcard-68 .ee-condition .ee-inline-math').count()>0);await page.locator('#mcard-19 .ticket-answer').last().locator('summary').click();assert.ok(await page.locator('#mcard-19 .ticket-answer').last().locator('.step .ee-inline-math').count()>0);assert.equal(await page.locator('#mcard-19 .katex-error').count(),0);
    await page.locator('[data-tab=examples]').click();await page.locator('#examples-thev>summary').click();assert.ok(await page.locator('#examples-thev .ee-inline-math').count()>0);assert.equal(await page.locator('#examples-thev .katex-error').count(),0);
    // The 20 source tasks are first; old IDs remain available with honest related-example URLs.
    await page.locator('[data-tab=practice]').click();assert.equal(await page.locator('#tiles .ee-tier').first().getAttribute('data-tier'),'0');assert.equal(await page.locator('#tiles .ee-tier[data-tier="0"] button[data-id]').count(),20);assert.equal(await page.locator('#tiles button[data-id]').count(),96);
    assert.equal(await page.locator('#tiles .ee-tier[data-tier="2"] button[data-id="25"]').count(),1);assert.equal(await page.locator('#tiles .ee-tier[data-tier="1"] button[data-id="19"]').count(),1);
    assert.ok(fs.existsSync(path.join(root,'archive/files/electrical/Экзамен/#Материал для подготовки к защитам 2026 (24.11.2026).pdf')));
    for(const id of [80,81,82,93,94])assert.equal((await progress())[String(id)],undefined,'symbolic answer display cannot grade '+id);
    await page.locator('#tiles button[data-id="80"]').click();assert.equal(await page.locator('#task #check').count(),0);assert.equal(await page.locator('#task .fields input').count(),0);assert.equal(await page.locator('#practice-answer').evaluate(n=>n.open),false);await page.locator('#practice-answer summary').click();assert.equal((await progress())['80'],undefined);await page.locator('#task [data-manual-grade="2"]').click();assert.equal((await progress())['80'],'ok');
    const sourceLink=page.locator('#task a[data-scan-pdf]');await sourceLink.click();await page.locator('dialog.fv-dialog[open]').waitFor();assert.match(await page.locator('dialog.fv-dialog iframe').getAttribute('src'),/#page=10/);await page.locator('dialog.fv-dialog .fv-close').click();
    await page.goto(base+'?ticket=80-77');await page.locator('#mcard-80').waitFor();assert.equal(await timer.textContent(),'Запустить таймер');assert.equal(await page.locator('#mcard-80 [data-ticket-check]').count(),0);await page.locator('#mcard-80 .ticket-answer').first().locator('summary').click();assert.equal((await history()).active.results['p:80'],undefined);assert.equal((await progress())['80'],'ok');await page.locator('#mcard-80 [data-ticket-grade="0"]').click();assert.equal((await history()).active.results['p:80'].grade,0);assert.equal((await progress())['80'],'bad');await page.locator('#mcard-77 .fields input').fill(String(3/7));await page.locator('#mcard-77 [data-ticket-check]').click();assert.equal((await progress())['77'],'ok');assert.equal(await page.locator('#finishMock').isEnabled(),true);
    await page.locator('[data-tab=examples]').click();assert.equal(await page.locator('#worked-list details[id^="examples-source-"]').count(),13);
    assert.deepEqual(errors,[]);console.log('Electrical: 96 cards, 20 sourced tasks, all original task conditions, all worked solutions, source links, manual systems and existing variant/progress/journal/timer verified in mobile+desktop Chromium.');
  } finally {if(browser)await browser.close();server.close();}
})().catch(err=>{console.error(err);process.exit(1)});
