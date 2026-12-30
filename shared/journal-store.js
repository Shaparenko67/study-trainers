/* Canonical journal model, independent of the UI or voice recording. */
(function(root,factory){
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.TrainerJournalStore=api;
})(typeof window==='object'?window:null,function(root){
 "use strict";
 const storageAPI=typeof module==='object'&&module.exports?require('./storage.js'):root.TrainerStorage;
 const KEY="trainers-journal-v1";
 const uid=()=>globalThis.crypto?.randomUUID?.()||Date.now()+"-"+Math.random().toString(36).slice(2);
 function create({storage=()=>storageAPI.synced(root),key=KEY,makeId=uid,now=()=>Date.now()}={}){
 function read(){const v=storageAPI.readJSON(storage(),key,{notes:{},drafts:{}});if(!v||typeof v!=="object"||Array.isArray(v)||!v.notes||!v.drafts||typeof v.notes!=="object"||typeof v.drafts!=="object"||Array.isArray(v.notes)||Array.isArray(v.drafts))throw Error("Некорректный журнал; сохраните резервную копию.");return v}

 function mutate(change){const s=read();change(s);storageAPI.writeJSON(storage(),key,s);return s}
 function list(s,scope){return Object.entries(s.notes).filter(([,n])=>n?.scope===scope&&!n.deleted).map(([key,n])=>({...n,key})).sort((a,b)=>b.time-a.time)}
 const draft=(scope,text)=>mutate(s=>{s.drafts[scope]=text});
 const add=(scope,text)=>mutate(s=>{s.notes[makeId()]={scope,text,time:now(),closed:false};delete s.drafts[scope]});
 const mark=(scope,id,closed)=>mutate(s=>{const n=s.notes[id];if(n?.scope===scope){if(closed)n.closed=true;else n.deleted=true}});
 return Object.freeze({read,mutate,list,draft,add,mark});
 }
 return Object.freeze({KEY,uid,create});
});
