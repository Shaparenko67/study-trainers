/* A single collapsed error-journal frame; canonical note handlers/storage stay in TrainerShared and adapters. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerJournal=api;
})(typeof window==='object'?window:null,function(root){
  'use strict';
  const esc=(typeof module==='object'&&module.exports?require('./escape.js'):root.TrainerEscape).html;
  const journalLabel=(typeof module==='object'&&module.exports?require('./labels.js'):root.TrainerLabels).journal;
  const safeCount=n=>Number.isFinite(Number(n))?Math.max(0,Math.trunc(Number(n))):0;
  function fold(body='',{count=0,attrs='',className='',scope=''}={}){
    return '<details class="trainer-journal-panel '+esc(className)+'" data-trainer-journal'+(scope?' data-journal-scope="'+esc(scope)+'"':'')+(attrs?' '+attrs:'')+'><summary>'+journalLabel+' <span data-journal-count>('+safeCount(count)+')</span></summary>'+body+'</details>';
  }
  const observers=new WeakMap(),openState=new Map(),wired=new WeakSet();
  function remember(panel){const key=panel.dataset.journalScope;if(!key)return;if(openState.has(key))panel.open=openState.get(key);if(!wired.has(panel)){wired.add(panel);const persist=open=>{if(panel.dataset.journalScope){openState.set(panel.dataset.journalScope,open);while(openState.size>300)openState.delete(openState.keys().next().value)}};panel.addEventListener('toggle',()=>{if(panel.isConnected)persist(panel.open)});panel.querySelector(':scope > summary')?.addEventListener('click',event=>{if(!event.defaultPrevented&&!event.target.closest('button,a'))persist(!panel.open)})}}
  function refresh(host){
    if(!host)return;
    const panels=host.matches?.('details[data-trainer-journal]')?[host]:[...host.querySelectorAll('details[data-trainer-journal]')];
    for(const panel of panels){
      if(!wired.has(panel))remember(panel);
      const h=panel.querySelector('.trainer-journal h4'),match=h?.textContent.match(/(\d+)\s+открыт/iu),badge=panel.querySelector('[data-journal-count]');
      if(match&&badge){const content='('+safeCount(match[1])+')';if(badge.textContent!==content)badge.textContent=content;}
      if(!observers.has(panel)&&root?.MutationObserver){
        const observer=new root.MutationObserver(()=>refresh(panel));observer.observe(panel,{subtree:true,childList:true,characterData:true});observers.set(panel,observer);
      }
    }
  }
  function mount(host,scope,{scopeKey=scope,mountJournal=root?.TrainerShared?.mountJournal}={}){
    if(!host||!scope)return null;
    let panel=host.matches?.('details')?host:host.querySelector(':scope > details[data-trainer-journal]');
    if(!panel){host.insertAdjacentHTML('beforeend',fold());panel=host.lastElementChild;}
    if(!panel.hasAttribute('data-trainer-journal')){
      const isOpen=panel.open;panel.classList.add('trainer-journal-panel');panel.dataset.trainerJournal='';
      const summary=panel.querySelector(':scope > summary');if(summary)summary.innerHTML=journalLabel+' <span data-journal-count>(0)</span>';
      else panel.insertAdjacentHTML('afterbegin','<summary>'+journalLabel+' <span data-journal-count>(0)</span></summary>');panel.open=isOpen;
    }
    if(panel.dataset.journalScope!==scopeKey&&!openState.has(scopeKey))panel.open=false;panel.dataset.journalScope=scopeKey;remember(panel);const open=panel.open;
    mountJournal?.(panel,scope);
    panel.open=open;refresh(panel);return panel;
  }
  function scan(){refresh(root?.document);}
  if(root?.document){root.document.addEventListener('DOMContentLoaded',scan,{once:true});const observer=new root.MutationObserver(records=>{
    for(const record of records)for(const node of record.addedNodes)if(node.nodeType===1&&(node.matches?.('details[data-trainer-journal]')||node.querySelector?.('details[data-trainer-journal]')))refresh(node);
  });observer.observe(root.document.documentElement,{subtree:true,childList:true});}
  return Object.freeze({fold,mount,refresh});
});
