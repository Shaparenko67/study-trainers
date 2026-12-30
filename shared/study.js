/* Compatibility facade: subject adapters keep their historical API and data. */
(function(root,factory){
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.TrainerShared=api;
})(typeof window==='object'?window:null,function(root){
"use strict";
const load=(name,global)=>typeof module==='object'&&module.exports?require('./'+name+'.js'):root[global];
const voice=load('voice','TrainerVoice'),store=load('journal-store','TrainerJournalStore'),view=load('journal-view','TrainerJournalView'),escape=load('escape','TrainerEscape');
const options=opts=>({...opts,mode:opts?.mode==='matan'?'scoped':opts?.mode==='diffeq'?'enhanced':opts?.mode});
return Object.freeze({
dictate:voice.dictate,journalMarkup:(entries,opts)=>view.journalMarkup(entries,options(opts)),journalEntries:(entries,opts)=>view.journalEntries(entries,options(opts)),mountJournal:view.mountJournal,uid:store.uid,esc:escape.html
});
});
