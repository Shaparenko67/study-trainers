// Run: CHROMIUM=/path/to/chromium node tests/scilab-variant-browser.test.cjs
// Exercises the actual /study-trainers/session/ projection of this revision, in isolated browser contexts.
const assert=require("node:assert/strict"),http=require("node:http"),path=require("node:path"),fs=require("node:fs"),os=require("node:os"),cp=require("node:child_process"),{chromium}=require("playwright");
const repo=path.resolve(__dirname,".."),temp=fs.mkdtempSync(path.join(os.tmpdir(),"scilab-preview-"));
const site=path.join(temp,"site"),session=path.join(site,"study-trainers","session");
fs.mkdirSync(session,{recursive:true});
const revision=cp.execFileSync("git",["rev-parse","HEAD"],{cwd:repo,encoding:"utf8"}).trim();
const archive=path.join(temp,"session.tar");
cp.execFileSync("git",["archive","--output="+archive,revision],{cwd:repo});
cp.execFileSync("tar",["-xf",archive,"-C",session]);fs.unlinkSync(archive);
// Overlay our working files as well, so it can also prove a patch before committing it.
for(const name of ["index.html","scilab/index.html"])fs.copyFileSync(path.join(repo,name),path.join(session,name));
cp.execFileSync("node",["tools/build-live-trainers.cjs",session,revision],{cwd:repo,stdio:"inherit"});
const server=http.createServer((req,res)=>{
 try{
  let file=path.resolve(site,decodeURIComponent(new URL(req.url,"http://127.0.0.1").pathname).replace(/^\//,""));
  if(!file.startsWith(site+"/")||!fs.existsSync(file)){res.writeHead(404);res.end();return}
  if(fs.statSync(file).isDirectory())file=path.join(file,"index.html");
  res.setHeader("content-type",({".js":"application/javascript",".html":"text/html",".css":"text/css",".json":"application/json"}[path.extname(file)]||"application/octet-stream"));res.end(fs.readFileSync(file));
 }catch{res.writeHead(404);res.end()}
});
(async()=>{
 let browser;
 try{
  await new Promise(r=>server.listen(0,"127.0.0.1",r));
  const root="http://127.0.0.1:"+server.address().port+"/study-trainers/session/";
  browser=await chromium.launch({executablePath:process.env.CHROMIUM||undefined,headless:true,args:["--no-sandbox","--disable-dev-shm-usage"]});
  const errors=[],context=await browser.newContext({viewport:{width:1280,height:800}}),p=await context.newPage();
  p.on("pageerror",e=>errors.push(e.message));p.on("dialog",d=>d.accept());
  const ready=async page=>page.waitForFunction(()=>window.TrainerView?.ready===true);
  const settle=()=>p.waitForTimeout(100);
  const headings=()=>p.locator("#ticket .card h3").allTextContents();
  const count=()=>p.locator("#ticket-history-count").innerText();
  const code=()=>new URL(p.url()).searchParams.get("ticket");
  const selected=()=>p.locator("[role=tab][aria-selected=true]").getAttribute("id");
  await p.goto(root,{waitUntil:"domcontentloaded"});assert.match(await p.getByRole("link",{name:/МОТС/}).innerText(),/53 задачи/);
  await p.getByRole("link",{name:/Scilab и Xcos/}).click();await ready(p);
  await p.locator("#thcard [data-r=bad]").click();assert.equal(await p.locator("#thcard [data-r=bad]").getAttribute("aria-pressed"),"true");
  await p.locator("#t4").click();await settle();assert.equal(await count(),"(0)");assert.deepEqual(await headings(),[]);assert.equal(code(),null);
  await p.reload({waitUntil:"domcontentloaded"});await ready(p);assert.equal(await selected(),"t4");assert.equal(await count(),"(0)");
  await p.locator("#newticket").click();await settle();const first=await headings(),firstCode=code();assert.equal(first.length,2);assert.ok(firstCode);assert.equal(await count(),"(1)");
  await p.locator("#tq [data-trainer-fold=answer] summary").click();await p.locator("#tq [data-r=ok]").click();await p.locator("#tt details[data-trainer-fold=solution]").first().locator("summary").click();await settle();
  assert.match(await p.locator("#ticket-progress").innerText(),/1 из 2/);assert.equal(await p.locator("#tt ol.steps>li.hid").count(),0);assert.equal(await p.locator("#tt ol.steps>li").first().isVisible(),true);
  await p.reload({waitUntil:"domcontentloaded"});await ready(p);assert.equal(await selected(),"t4");assert.deepEqual(await headings(),first);assert.equal(code(),firstCode);assert.equal(await count(),"(1)");assert.match(await p.locator("#ticket-progress").innerText(),/1 из 2/);assert.equal(await p.locator("#tq .ans").isVisible(),true);assert.equal(await p.locator("#tt ol.steps>li.hid").count(),0);assert.equal(await p.locator("#tt ol.steps>li").first().isVisible(),true);
  await p.locator("#t1").click();await settle();assert.equal(code(),null);assert.equal(await selected(),"t1");
  await p.goBack();await settle();assert.equal(await selected(),"t4");assert.equal(code(),firstCode);assert.deepEqual(await headings(),first);
  await p.goForward();await settle();assert.equal(await selected(),"t1");assert.equal(code(),null);
  await p.locator("#t4").click();await settle();assert.deepEqual(await headings(),first);assert.equal(await count(),"(1)");
  await p.locator("#ticket-code-summary").click();await p.locator("#ticket-code").fill("B1-B2");await p.locator("#ticket-code-submit").click();assert.equal(await p.locator("#ticket-code-error").isVisible(),true);assert.equal(await count(),"(1)");
  const fixed=firstCode==="В1-G2"?"В2-G3":"В1-G2";await p.locator("#ticket-code").fill(fixed.replace("В","B"));await p.locator("#ticket-code-submit").click();await settle();assert.equal(code(),fixed);assert.equal(await count(),"(2)");
  const fixedHeadings=await headings(),fixedUrl=p.url();assert.notDeepEqual(fixedHeadings,first);assert.match(await p.locator("#ticket-progress").innerText(),/0 из 2/);assert.equal(await p.locator("#tq .ans").isVisible(),false);
  await p.goBack();await settle();assert.equal(code(),firstCode);assert.deepEqual(await headings(),first);assert.match(await p.locator("#ticket-progress").innerText(),/1 из 2/);
  await p.goForward();await settle();assert.equal(code(),fixed);assert.deepEqual(await headings(),fixedHeadings);
  const mobile=await browser.newPage({viewport:{width:375,height:812}});mobile.on("pageerror",e=>errors.push(e.message));await mobile.goto(fixedUrl,{waitUntil:"domcontentloaded"});await ready(mobile);assert.deepEqual(await mobile.locator("#ticket .card h3").allTextContents(),fixedHeadings);assert.equal(await mobile.locator("#ticket-history-count").innerText(),"(1)");assert.equal(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+2),true);
  await mobile.locator("#ticket-close").click();assert.equal(new URL(mobile.url()).searchParams.has("ticket"),false);await mobile.locator("#ticket-history-summary").click();await mobile.locator("[data-ticket-resume]").click();assert.deepEqual(await mobile.locator("#ticket .card h3").allTextContents(),fixedHeadings);
  await mobile.locator("#tq [data-r=ok]").click();await mobile.reload({waitUntil:"domcontentloaded"});await ready(mobile);await mobile.locator("#tq [data-undo-grade]").click();assert.match(await mobile.locator("#ticket-progress").innerText(),/0 из 2/);assert.match(await mobile.locator("#prog").innerText(),/Теория: знаю 0 из 10/);await mobile.locator("#tq [data-r=ok]").click();await mobile.locator("#tt [data-r=bad]").click();await mobile.locator("#ticket-finish").click();assert.match(await mobile.locator("#ticket-progress").innerText(),/Вариант завершён/);assert.equal(await mobile.locator("#tq [data-r=ok]").isDisabled(),true);
  await mobile.locator("#ticket-repeat").click();assert.match(await mobile.locator("#ticket-progress").innerText(),/0 из 2/);assert.equal(await mobile.locator("#ticket-history-count").innerText(),"(2)");
  mobile.on("dialog",d=>d.accept());await mobile.locator("#ticket-close").click();await mobile.locator("#ticket-history-summary").click();await mobile.locator("[data-ticket-delete]").first().click();assert.equal(await mobile.locator("#ticket-history-count").innerText(),"(1)");assert.match(await mobile.locator("#prog").innerText(),/Теория: знаю 1 из 10/);
  await p.goto(root+"scilab/?ticket=INVALID",{waitUntil:"domcontentloaded"});await ready(p);assert.equal(await p.locator("#ticket-code-error").isVisible(),true);assert.deepEqual(await headings(),[]);
  assert.deepEqual(errors,[]);console.log("Scilab ticket lifecycle: desktop+375px mobile, refresh, link, grading, reveal, validation, history and back/forward passed");
 }finally{await browser?.close();server.close();fs.rmSync(temp,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
