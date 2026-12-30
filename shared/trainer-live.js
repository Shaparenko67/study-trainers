/* Only in the assembled /session/ trainers. Never evaluates, imports, or runs remote source. */
(function(root,factory){
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root&&api)root.TrainerLive=api;
})(typeof window==='object'?window:null,function(root){
"use strict";
if(!root?.document)return null;
const meta=document.querySelector('meta[name="trainer-live"]');
const subject=meta?.dataset.subject,revision=meta?.dataset.revision,baseline=meta?.dataset.source,manifestDigest=meta?.dataset.manifest,sourcePath=meta?.dataset.sourcePath??subject+"/index.html";
if(!meta||!location.pathname.startsWith('/study-trainers/session/')||!Object.hasOwn(window.StudyCards?.banks||{},subject)||!/^\w{40}$/.test(revision)||!/^\w{64}$/.test(baseline))return;
const data=window.TrainerLiveData,tagPattern=/<\/?[A-Za-z][\w-]*(?:\s+[^<>]*?)?\/?>/g;
if(![subject+'/index.html',subject+'/bank.js'].includes(sourcePath))return;
const remote='https://raw.githubusercontent.com/shafed/study-trainers/main/'+sourcePath;
const markerKey='study-trainers:card-update:'+subject;
const readMarker=()=>{try{return localStorage.getItem(markerKey)}catch{return null}};
let seen=readMarker(),loadedHash=baseline,overrides=new Map(),preparing,reloading=false;
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
async function read(url,signal,max){
 const res=await fetch(url,{signal,cache:'no-store',credentials:'omit',redirect:'error'});
 if(!res.ok)throw Error('HTTP '+res.status);
 const length=Number(res.headers.get('content-length'));if(length>max)throw Error('Large response');
 const body=await res.text();if(body.length>max)throw Error('Large response');return body;
}
async function requestLatest(signal){const raw=await read(remote+'?v='+Date.now(),signal,1000000);return {raw,digest:await hash(raw)}}
function applyTags(value,tags){
 let i=0;const actual=value.match(tagPattern)||[];
 if(actual.length!==tags.length)throw Error('Published markup differs');
 return value.replace(tagPattern,()=>tags[i++]);
}
const initial=(async()=>{
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),2300);
 try{
  const fresh=await requestLatest(controller.signal);
  if(fresh.digest===baseline)return {digest:baseline,changes:[]};
  if(!/^[a-f0-9]{64}$/.test(manifestDigest||''))throw Error('Missing pinned manifest');
  const rawManifest=await read('trainer-live.'+revision+'.json',controller.signal,2000000);
  if(await hash(rawManifest)!==manifestDigest)throw Error('Wrong manifest digest');
  const manifest=JSON.parse(rawManifest);
  if(manifest.subject!==subject||manifest.revision!==revision||manifest.path!==sourcePath||manifest.source!==baseline)throw Error('Wrong bank revision');
  const current=data.inspect(fresh.raw,subject);
  if(await hash(current.shape)!==manifest.shape)throw Error('A structural update needs deployment');
  const changes=data.mapChanges(manifest.fields,current.list);
  for(const [i,f] of changes)f.val=applyTags(f.val,manifest.publishedTags[i]);
  return {digest:fresh.digest,changes};
 }catch{return {digest:baseline,changes:[]}}
 finally{clearTimeout(timer)}
})();
function htmlPatches(changes){
 const list=changes.filter(([,f])=>f.format==='html');
 if(!list.length)return [];
 const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_COMMENT),markers=new Map();
 for(let n=walker.nextNode();n;n=walker.nextNode()){
  const m=/^trainer-live:(\d+):(start|end)$/.exec(n.nodeValue);
  if(m)markers.set(m[1]+':'+m[2],n);
 }
 return list.map(([i,f])=>{
  const a=markers.get(i+':start'),b=markers.get(i+':end');
  if(!a||!b||a.parentNode!==b.parentNode)throw Error('Missing published card block');
  const template=document.createElement('template');template.innerHTML=f.val;
  for(const el of template.content.querySelectorAll('*')){
   if(/^(SCRIPT|OBJECT|EMBED|IFRAME|BASE|FORM|META|LINK)$/i.test(el.tagName)||
    [...el.attributes].some(x=>/^on/i.test(x.name)||x.name==='srcdoc'||/^\s*(?:(?:javascript|vbscript)\s*:|data\s*:\s*text\/html)/i.test(x.value)))throw Error('Unsafe card markup');
  }
  const range=document.createRange();range.setStartAfter(a);range.setEndBefore(b);
  return {range,fragment:template.content,article:f.attr&&a.parentElement.closest('article'),title:f.attr&&template.content.textContent};
 });
}
async function prepare(){
 if(preparing)return preparing;
 preparing=(async()=>{try{
  const {digest,changes}=await initial;
  // Validate all fragments before changing any published card.
  const patches=htmlPatches(changes);
  for(const p of patches){p.range.deleteContents();p.range.insertNode(p.fragment);if(p.article)p.article.setAttribute('data-name',p.title)}
  overrides=new Map(changes);loadedHash=digest;
 }catch{overrides=new Map();loadedHash=baseline}})();
 return preparing;
}
function raw(i){return (strings,...values)=>{
 const item=overrides.get(i);if(!item)return String.raw(strings,...values);
 const parts=data.templateParts(item.val);
 if(parts.length!==values.length*2+1)return String.raw(strings,...values);
 return parts.filter((_,k)=>k%2===0).map((part,k)=>part+(k<values.length?String(values[k]):'')).join('');
}}
const value=(i,fallback)=>overrides.get(i)?.val??fallback;
const marker=(i,j,fallback)=>overrides.get(i)?.markers[j]?.value??fallback;
function reload(){if(!reloading){reloading=true;location.reload()}}
window.addEventListener('pageshow',async e=>{
 if(!e.persisted)return;
 if(readMarker()!==seen)return reload();
 // A back/forward cached page can also have been changed by a local editor.
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),1600);
 try{const x=await requestLatest(controller.signal);if(x.digest!==loadedHash)reload()}catch{}finally{clearTimeout(timer)}
});
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&readMarker()!==seen)reload()});
return Object.freeze({prepare,value,marker,raw});
});
