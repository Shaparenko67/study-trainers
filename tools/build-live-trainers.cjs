#!/usr/bin/env node
// Assemble a read-only live data layer for /session/ only. Never modify repository source or stable pages.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto'),cp=require('node:child_process');
const root=process.argv[2],revision=process.argv[3];
if(!root||!/^\w{40}$/.test(revision)||path.basename(root)!=='session')throw Error('Usage: build-live-trainers.cjs site/session <commit>');
const sandbox={window:{},console};vm.runInNewContext(fs.readFileSync('shared/cards.js','utf8'),sandbox);vm.runInNewContext(fs.readFileSync('shared/trainer-live-data.js','utf8'),sandbox);
const {inspect,safeManifest}=sandbox.window.TrainerLiveData;
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const tagPattern=/<\/?[A-Za-z][\w-]*(?:\s+[^<>]*?)?\/?>/g;
for(const subject of Object.keys(sandbox.window.StudyCards.banks)){
 const filename=path.join(root,subject,'index.html');
 const readSource=file=>cp.execFileSync('git',['show',revision+':'+file],{encoding:'utf8',maxBuffer:5e6});
 const rawIndex=readSource(subject+'/index.html');
 const sourcePath=sandbox.window.StudyCards.sourcePath(subject,rawIndex),external=sourcePath.endsWith('/bank.js');
 const raw=external?readSource(sourcePath):rawIndex,original=inspect(raw,subject);
 const publishedIndex=fs.readFileSync(filename,'utf8');
 const published=external?fs.readFileSync(path.join(root,sourcePath),'utf8'):publishedIndex,current=inspect(published,subject);
 const duTheory=external&&subject==='diffeq'?sandbox.window.StudyCards.diffeqTheoryBlock(raw):null;
 if(external&&(!original.list.length||subject==='diffeq'&&!duTheory||
    original.list.some(f=>f.format==='html'&&(!duTheory||f.start<duTheory.start||f.end>duTheory.end))))
  throw Error(subject+': external bank must contain all editable fields as JavaScript literals or exact DU theory markup');
 if(original.list.length!==current.list.length||original.list.some((a,i)=>['key','label','kind','format'].some(k=>a[k]!==current.list[i][k])))throw Error(subject+': build field mismatch');
 const manifest={subject,revision,path:sourcePath,source:sha(raw),shape:sha(original.shape),fields:safeManifest(original.list),publishedTags:current.list.map(f=>f.val.match(tagPattern)||[])};
 const manifestBody=JSON.stringify(manifest),manifestDigest=sha(manifestBody);
 // A cached HTML must never pair its embedded indices with another revision's manifest.
 const manifestName='trainer-live.'+revision+'.json';
 fs.writeFileSync(path.join(root,subject,manifestName),manifestBody);
 // Older clients without a pinned manifest fail closed and use their embedded cards.
 fs.rmSync(path.join(root,subject,'trainer-live.json'),{force:true});
 const edits=[];
 for(let i=0;i<current.list.length;i++){
  const f=current.list[i];
  if(f.format==='raw')edits.push([f.start,f.start+1,'window.TrainerLive.raw('+i+')']);
  else if(f.format==='string')edits.push([f.start,f.end,'window.TrainerLive.value('+i+','+f.literal+')']);
  else {
   edits.push([f.end,f.end,'<!--trainer-live:'+i+':end-->'],[f.start,f.start,'<!--trainer-live:'+i+':start-->']);
  }
  for(let j=0;j<f.markers.length;j++){const m=f.markers[j];edits.push([m.start,m.end,'window.TrainerLive.marker('+i+','+j+','+m.value+')'])}
 }
 let result=published,limit=result.length;
 for(const [a,b,v] of edits.sort((x,y)=>y[0]-x[0])){if(b>limit)throw Error('overlap');result=result.slice(0,a)+v+result.slice(b);limit=a}
 // A separate bank is a self-contained classic script of data literals.
 // During live assembly, execute the patched bank only AFTER the manifest
 // preparation; stable and local raw pages keep their ordinary script tag.
 let bank='';
 if(external){
  bank=result;
  if(/<\/script\b/i.test(bank))throw Error(subject+': escape closing script tags inside bank literals before embedding');
  const tags=[...publishedIndex.matchAll(/<script\b[^>]*>\s*<\/script\s*>/gi)].filter(m=>/\bsrc\s*=\s*["'](?:\.\/)?bank\.js(?:\?[^"']*)?["']/i.test(m[0]));
  if(tags.length!==1||/\b(?:async|defer|type)\s*(?:=|\s|>)/i.test(tags[0][0]))throw Error(subject+': expected one classic bank.js script');
  const adapterTags=[...publishedIndex.matchAll(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi)].filter(m=>/\bdata-trainer-adapter(?:\s|=|$)/i.test(m[1]));
  if(adapterTags.length!==1||tags[0].index>=adapterTags[0].index)throw Error(subject+': bank.js must precede data-trainer-adapter');
  result=publishedIndex.slice(0,tags[0].index)+publishedIndex.slice(tags[0].index+tags[0][0].length);
  // Static materialization of DU's trusted, local theory template keeps the
  // original DOM markers available BEFORE TrainerLive.prepare() patches it.
  // Never run the external bank to obtain HTML or execute remote text.
  if(duTheory){
   const theory=sandbox.window.StudyCards.diffeqTheoryBlock(bank);
   if(!theory)throw Error('diffeq: missing theory template');
   const slot='<div id="theorySource" hidden></div>';
   if(result.split(slot).length!==2)throw Error('diffeq: expected exactly one empty theorySource');
   result=result.replace(slot,()=>'<div id="theorySource" hidden>'+theory.html+'</div>');
   bank=bank.slice(0,theory.declStart)+bank.slice(theory.declEnd);
  }
 }
 const fallback='window.TrainerLive ||= {prepare:async()=>{},value:(_,v)=>v,marker:(_,__,v)=>v,raw:()=>String.raw};';
 const scripts=external?[...result.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)].filter(m=>/\bdata-trainer-adapter(?:\s|=|$)/i.test(m[1])):[...result.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 const main=external?(scripts.length===1?scripts[0]:null):scripts.sort((a,b)=>b[1].length-a[1].length)[0];
 if(!main)throw Error(subject+': missing main adapter script');
 let body=external?main[2]:main[1];
 if(external){
  const src=main[1].match(/\bsrc\s*=\s*(["'])(.*?)\1/i)?.[2];
  if(/\b(?:async|defer|type)\s*(?:=|\s|$)/i.test(main[1]))throw Error(subject+': expected classic synchronous adapter');
  if(src!==undefined){
   if(!/^(?:\.\/)?adapter\.js(?:\?[^"']*)?$/.test(src)||body.trim())throw Error(subject+': invalid external adapter path');
   body=fs.readFileSync(path.join(root,subject,'adapter.js'),'utf8');
   if(/<\/script\b/i.test(body))throw Error(subject+': escape closing script tags inside adapter literals before embedding');
  }
 }
 if(!body.trim()||!external&&body.length<1000)throw Error(subject+': missing main adapter script');
 let wrapped;
 if(/^\s*\(async\s*\(\)\s*=>\s*\{/.test(body)){
  wrapped=fallback+'\n'+body.replace(/^(\s*\(async\s*\(\)\s*=>\s*\{)/,(m,prefix)=>prefix+'\nawait window.TrainerLive.prepare();\n'+bank+'\n');
 }else wrapped=fallback+'\n(async()=>{await window.TrainerLive.prepare();\n'+bank+'\n'+body+'\n})();';
 // Syntax-check with Node before publishing; all in-app expressions remain local trusted source.
 new vm.Script(wrapped);
 result=result.slice(0,main.index)+'<script>'+wrapped+'</script>'+result.slice(main.index+main[0].length);
 const nonce=crypto.randomBytes(18).toString('base64');
 // No injected data can run inline scripts/event handlers. Existing local and KaTeX/Supabase scripts remain allowed.
 result=result.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,block=>block.replace(/^<script\b[^>]*>/i,tag=>/\bsrc\s*=/i.test(tag)?tag:tag.replace(/^<script/i,'<script nonce="'+nonce+'"')));
 result=result.replace('media="print" onload="this.media=\'all\'"','media="all"');
 const info='<meta name="trainer-live" data-subject="'+subject+'" data-source="'+sha(raw)+'" data-revision="'+revision+'" data-source-path="'+sourcePath+'" data-manifest="'+manifestDigest+'">'+
 '<meta http-equiv="Content-Security-Policy" content="script-src \'self\' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com \'nonce-'+nonce+'\'; script-src-attr \'none\'; object-src \'none\'; base-uri \'self\'; form-action \'self\'">'+
 '<script src="../shared/cards.js?v=1"></script><script src="../shared/trainer-live-data.js?v=1"></script><script src="../shared/trainer-live.js?v=1"></script>';
 if(!/<head\b[^>]*>/i.test(result))throw Error(subject+' missing head');
 result=result.replace(/<head\b[^>]*>/i,m=>m+info);
 fs.writeFileSync(filename,result);
 console.log(subject+': '+current.list.length+' live fields');
}
