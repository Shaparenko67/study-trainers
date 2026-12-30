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
 const raw=cp.execFileSync('git',['show',revision+':'+subject+'/index.html'],{encoding:'utf8',maxBuffer:5e6});
 const original=inspect(raw,subject);
 const published=fs.readFileSync(filename,'utf8'),current=inspect(published,subject);
 if(original.list.length!==current.list.length||original.list.some((a,i)=>['key','label','kind','format'].some(k=>a[k]!==current.list[i][k])))throw Error(subject+': build field mismatch');
 const manifest={subject,revision,source:sha(raw),shape:sha(original.shape),fields:safeManifest(original.list),publishedTags:current.list.map(f=>f.val.match(tagPattern)||[])};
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
 const fallback='window.TrainerLive ||= {prepare:async()=>{},value:(_,v)=>v,marker:(_,__,v)=>v,raw:()=>String.raw};';
 const scripts=[...result.matchAll(/<script>([\s\S]*?)<\/script>/g)];
 const main=scripts.sort((a,b)=>b[1].length-a[1].length)[0];
 if(!main||main[1].length<1000)throw Error(subject+': missing main script');
 const body=main[1];
 let wrapped;
 if(/^\s*\(async\s*\(\)\s*=>\s*\{/.test(body)){
  wrapped=fallback+'\n'+body.replace(/^(\s*\(async\s*\(\)\s*=>\s*\{)/,'$1\nawait window.TrainerLive.prepare();\n');
 }else wrapped=fallback+'\n(async()=>{await window.TrainerLive.prepare();\n'+body+'\n})();';
 // Syntax-check with Node before publishing; all in-app expressions remain local trusted source.
 new vm.Script(wrapped);
 result=result.slice(0,main.index)+'<script>'+wrapped+'</script>'+result.slice(main.index+main[0].length);
 const nonce=crypto.randomBytes(18).toString('base64');
 // No injected data can run inline scripts/event handlers. Existing local and KaTeX/Supabase scripts remain allowed.
 result=result.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi,block=>block.replace(/^<script\b[^>]*>/i,tag=>/\bsrc\s*=/i.test(tag)?tag:tag.replace(/^<script/i,'<script nonce="'+nonce+'"')));
 result=result.replace('media="print" onload="this.media=\'all\'"','media="all"');
 const info='<meta name="trainer-live" data-subject="'+subject+'" data-source="'+sha(raw)+'" data-revision="'+revision+'" data-manifest="'+manifestDigest+'">'+
 '<meta http-equiv="Content-Security-Policy" content="script-src \'self\' https://cdn.jsdelivr.net https://cdnjs.cloudflare.com \'nonce-'+nonce+'\'; script-src-attr \'none\'; object-src \'none\'; base-uri \'self\'; form-action \'self\'">'+
 '<script src="../shared/cards.js?v=1"></script><script src="../shared/trainer-live-data.js?v=1"></script><script src="../shared/trainer-live.js?v=1"></script>';
 if(!/<head\b[^>]*>/i.test(result))throw Error(subject+' missing head');
 result=result.replace(/<head\b[^>]*>/i,m=>m+info);
 fs.writeFileSync(filename,result);
 console.log(subject+': '+current.list.length+' live fields');
}
