/* Compatibility facade: subject adapters keep their historical API and data. */
(function(root,factory){
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.TrainerShared=api;
})(typeof window==='object'?window:null,function(root){
"use strict";
const load=(name,global)=>typeof module==='object'&&module.exports?require('./'+name+'.js'):root[global];
const voice=load('voice','TrainerVoice'),store=load('journal-store','TrainerJournalStore'),view=load('journal-view','TrainerJournalView'),escape=load('escape','TrainerEscape');
const intervals=Object.freeze([900000,86400000,259200000,604800000,1209600000,2592000000]);
const options=opts=>({...opts,mode:opts?.mode==='matan'?'scoped':opts?.mode==='diffeq'?'enhanced':opts?.mode});
return Object.freeze({
dictate:voice.dictate,journalMarkup:(entries,opts)=>view.journalMarkup(entries,options(opts)),journalEntries:(entries,opts)=>view.journalEntries(entries,options(opts)),mountJournal:view.mountJournal,intervals,uid:store.uid,esc:escape.html
});
});
