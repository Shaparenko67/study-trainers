/* Data-only live card projection. The parser reads literals, never evaluates source. */
(function(root,factory){
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.TrainerLiveData=api;
})(typeof window==='object'?window:null,function(root){
"use strict";
const tags=/<\/?[A-Za-z][\w-]*(?:\s+[^<>]*?)?\/?>/g;
const templateParts=v=>v.split(/(\$\{(?:[^{}]|\{[^{}]*\})*\})/g);
function inspect(source,subject){
 const cards=root.StudyCards.scan(source,subject),list=[],ranges=[];
 for(const card of cards)for(const f of card.fields){
  const literal=source.slice(f.start,f.end),format=subject==='diffeq'&&['html','title'].includes(f.kind)?'html':literal.startsWith('R`')?'raw':literal[0]==='"'||literal[0]==="'"?'string':'html';
  const i=list.length, markers=(f.markers||[]).map(m=>({marker:m.marker,value:+m.value,start:m.start,end:m.end}));
  const attr=f.attr?{start:f.attr[0],end:f.attr[0]+f.attr[1],value:source.slice(f.attr[0],f.attr[0]+f.attr[1])}:null;
  const val=format==='string'&&literal[0]==='"'?JSON.parse(literal):format==='raw'?literal.slice(2,-1):f.value;
  list.push({key:card.key,label:f.label,kind:f.kind,format,value:f.value,val,markers,attr,start:f.start,end:f.end,literal});
  ranges.push([f.start,f.end,'field:'+i+':'+format]);
  markers.forEach((m,j)=>ranges.push([m.start,m.end,'marker:'+i+':'+j]));
  if(attr)ranges.push([attr.start,attr.end,'attr:'+i]);
 }
 let shape='',at=0;
 for(const [a,b,key] of ranges.sort((x,y)=>x[0]-y[0])){
  if(a<at||b<a)throw Error('Overlapping fields');
  shape+=source.slice(at,a)+'\u0000'+key+'\u0000';at=b;
 }
 shape+=source.slice(at);
 return {list,shape};
}
function acceptable(base,next){
 const keys=['key','label','kind','format'];if(keys.some(k=>base[k]!==next[k]))return false;
 if(base.markers.length!==next.markers.length||base.markers.some((m,i)=>m.marker!==next.markers[i].marker))return false;
 if(!!base.attr!==!!next.attr)return false;
 if(base.value===next.value&&base.val===next.val&&base.markers.every((m,i)=>m.value===next.markers[i].value)&&base.attr?.value===next.attr?.value)return true;
 const check={value:base.value,markers:base.markers};
 if(window.StudyCards.problem(check,next.value))return false;
 // Reject malformed tags that aren't recognized as tags, and executable URL/attribute payloads.
 const bare=next.val.replace(tags,'');
 if(/<\s*[!/?A-Za-z]/.test(bare)||/(?:javascript\s*:|vbscript\s*:|data\s*:\s*text\/html|\bon[a-z]+\s*=|\bsrcdoc\s*=)/i.test(bare))return false;
 if(next.format==='raw'){
  const a=templateParts(base.val),b=templateParts(next.val);
  if(a.length!==b.length||a.some((x,i)=>i%2?x!==b[i]:/`|\$\{|\\$/.test(b[i])))return false;
 }
 if(next.attr&&next.attr.value!==next.val.replace(/<[^>]*>/g,'').replaceAll('"','&quot;'))return false;
 return true;
}
function mapChanges(base,next){
 if(base.length!==next.length)throw Error('Card structure changed');
 const changes=[];
 for(let i=0;i<base.length;i++){
  const a=base[i],b=next[i];if(!acceptable(a,b))throw Error('Card field changed incompatibly');
  if(a.value!==b.value||a.val!==b.val||a.markers.some((m,j)=>m.value!==b.markers[j].value)||a.attr?.value!==b.attr?.value)changes.push([i,b]);
 }
 return changes;
}
// Browsers drop line breaks and tabs inside a URL, so the check reads the value without them.
function unsafeAttribute(name,value){
 return /^on/i.test(name)||/^srcdoc$/i.test(name)||/(?:java|vb)script:|^data:(?!image\/)/i.test(String(value).replace(/[\0-\x20]+/g,''));
}
function safeManifest(list){return list.map(({key,label,kind,format,value,val,markers,attr})=>({key,label,kind,format,value,val,markers:markers.map(({marker,value})=>({marker,value})),attr:attr&&{value:attr.value}}))}
return Object.freeze({inspect,templateParts,mapChanges,safeManifest,unsafeAttribute});
});
