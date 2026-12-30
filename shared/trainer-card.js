/* Shared disclosure markup and transient UI state. Subject adapters own content and grades. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerCard=api;
})(typeof window==='undefined'?null:window,function(){
  'use strict';
  const labels=Object.freeze({answer:'Ответ',solution:'Разбор',hint:'Подсказка',statement:'Формулировка',proof:'Доказательство',idea:'Идея доказательства'});
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // The body and optional header controls are already rendered by the subject adapter.
  function fold(kind,body,options={}){
    const title=options.title??labels[kind]??kind;
    const copyTitle=options.copyTitle??title;
    const copy=options.copy?'<button type="button" class="theorem-copy" title="Копировать" data-copy-title="'+esc(copyTitle)+'" aria-label="Копировать: '+esc(copyTitle)+'" aria-live="polite">Копировать</button>':'';
    const classes=['trainer-fold',options.className].filter(Boolean).join(' ');
    return '<details class="'+esc(classes)+'" data-trainer-fold="'+esc(kind)+'"'+(options.attrs?' '+options.attrs:'')+(options.open?' open':'')+'><summary>'+esc(title)+copy+(options.controls||'')+'</summary><div class="trainer-fold-body'+(options.bodyClass?' '+esc(options.bodyClass):'')+'">'+body+'</div></details>';
  }
  const snapshots=new WeakMap();
  function marked(root){return [...root.querySelectorAll('details[data-trainer-fold]')]}
  function scope(el){
    const owner=el.closest?.('[data-trainer-fold-scope],[data-ticket-card],[data-ticket-entry]');
    return owner?.dataset.trainerFoldScope??owner?.dataset.ticketCard??owner?.dataset.ticketEntry??'';
  }
  function read(root){return marked(root).map(el=>[el.dataset.trainerFold,el.open,scope(el)])}
  function apply(root,values){
    const seen=new Map(),byKind=new Map();
    for(const [role,open,owner=''] of values||[]){const key=JSON.stringify([owner,role]);if(!byKind.has(key))byKind.set(key,[]);byKind.get(key).push(open)}
    for(const el of marked(root)){
      const key=JSON.stringify([scope(el),el.dataset.trainerFold]),index=seen.get(key)||0;seen.set(key,index+1);
      const old=byKind.get(key)?.[index];if(old!==undefined)el.open=old;
    }
  }
  function begin(root,key,{reset=false}={}){
    if(!root)return;
    const state=snapshots.get(root)||{current:null,cards:new Map()};
    if(state.current!==null)state.cards.set(state.current,read(root));
    if(reset)state.cards.delete(String(key));
    state.current=String(key);
    // Session-local state, not canonical progress. Keep only the most recent card visits.
    while(state.cards.size>100)state.cards.delete(state.cards.keys().next().value);
    snapshots.set(root,state);
  }
  function end(root){
    const state=snapshots.get(root);if(state)apply(root,state.cards.get(state.current));
  }
  function replace(root,key,html,options){
    begin(root,key,options);root.innerHTML=html;end(root);
  }
  function forget(root,key){
    const state=snapshots.get(root);if(!state)return;
    if(key===undefined){snapshots.delete(root);return}
    state.cards.delete(String(key));if(state.current===String(key))state.current=null;
  }
  return Object.freeze({labels,fold,read,apply,begin,end,replace,forget});
});
