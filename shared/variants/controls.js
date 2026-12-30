/* Independent TrainerVariants controls module. Assembled by tools/build-trainer-variants.cjs. */
module.exports=function(labels,element){
  'use strict';
  function renderHistoryRows({host,counter,attempts,count,summary,codeFor,onOpen,onDelete,onRepeat,repeatCompleted=false,unavailableEntries=()=>[]}){
    host=element(host);counter=element(counter);
    if(!host)return;
    const doc=host.ownerDocument;
    const rows=[...new Map(attempts.map(a=>[a.id,a])).values()].sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt));
    if(counter)counter.textContent='('+rows.length+')';
    const focused=doc.activeElement,focusedRow=host.contains(focused)?focused?.closest?.('[data-attempt-id]'):null;
    const actionName=focusedRow?['ticketResume','ticketRepeat','ticketDelete'].find(k=>focused.dataset?.[k]):null;
    const focusId=focusedRow?.dataset.attemptId,focusIndex=focusId?rows.findIndex(a=>a.id===focusId):-1;
    host.replaceChildren();
    function make(tag,classname,txt){const el=doc.createElement(tag);if(classname)el.className=classname;if(txt!==undefined)el.textContent=txt;return el}
    function button(text,fn,id,name){const b=make('button','btn',text);b.type='button';b.dataset[name]=id;b.addEventListener('click',()=>fn(id));return b}
    host.append(make('p','muted trainer-variant-history-local','История хранится только в этом браузере.'));
    for(const [title,group] of [[labels.unfinished,rows.filter(a=>!a.finishedAt)],[labels.finished,rows.filter(a=>a.finishedAt)]]){
      if(!group.length)continue;
      host.append(make('h3','trainer-variant-history-heading',title));
      for(const a of group){
        const row=make('div','ticket-history-entry trainer-variant-history-row');row.dataset.attemptId=a.id;
        const info=make('div','trainer-variant-history-info'),unavailable=unavailableEntries(a);
        info.append(make('code','ticket-history-code',unavailable.length?a.code:codeFor(a)),
          make('div','muted trainer-variant-history-meta',new Date(a.finishedAt||a.startedAt).toLocaleString('ru-RU')+' · '+count(a)+'/'+a.entries.length+' оценено'));
        if(a.finishedAt)info.append(make('div','muted trainer-variant-history-meta',summary(a)));
        const actions=make('div','ticket-history-actions trainer-variant-history-actions');
        if(unavailable.length)info.append(make('p','muted trainer-variant-history-meta','Недоступных карточек: '+unavailable.length+'. Вариант сохранён.'));
        else{
          actions.append(button(a.finishedAt?labels.open:labels.resume,onOpen,a.id,'ticketResume'));
          if(a.finishedAt&&repeatCompleted)actions.append(button(labels.repeat,onRepeat,a.id,'ticketRepeat'));
        }
        actions.append(button(labels.delete,onDelete,a.id,'ticketDelete'));
        row.append(info,actions);host.append(row);
      }
    }
    if(!rows.length)host.append(make('p','muted',labels.empty));
    if(focusId){
      const rendered=[...host.querySelectorAll('[data-attempt-id]')];
      const row=rendered.find(el=>el.dataset.attemptId===focusId)||rendered[Math.max(0,Math.min(focusIndex,rendered.length-1))];
      const focus=row&&([...row.querySelectorAll('button')].find(el=>actionName&&el.dataset[actionName])||row.querySelector('button'));
      if(focus)focus.focus({preventScroll:true});
      else host.closest('details')?.querySelector('summary')?.focus({preventScroll:true});
    }
  }
  // Existing subject controls can keep their IDs and layout; shared wiring and labels remain identical.
  function progressText(attempt,count=0){
    if(!attempt)return '';
    const total=Array.isArray(attempt.entries)?attempt.entries.length:0;
    const graded=Number.isFinite(count)?Math.max(0,Math.min(total,Math.trunc(count))):0;
    return (attempt.finishedAt?'Вариант завершён · ':'')+'Оценено '+graded+' из '+total;
  }
  function mountControls({random,codeForm,codeInput,codeButton,codeSummary,historySummary,historyCounter,close,complete,repeat,
    bottomComplete,onRandom,onCode,onClose,onComplete,onRepeat,historyHost,store,historyOptions={},status}={}){
    const get=element,r=get(random),form=get(codeForm),input=get(codeInput),submit=get(codeButton),hs=get(historySummary),
      c=get(close),f=get(complete),b=get(bottomComplete),rp=get(repeat),st=get(status);
    function wire(el,label,fn){if(!el)return;el.textContent=label;if(fn)el.onclick=e=>{e.preventDefault();fn(e)}}
    wire(r,labels.random,onRandom);wire(submit,labels.open);wire(get(codeSummary),labels.codeDisclosure);
    wire(c,labels.close,onClose);wire(f,labels.complete,onComplete);if(b&&!f)wire(b,labels.complete,onComplete);else if(b)b.hidden=true;wire(rp,labels.repeat,onRepeat);
    if(hs){const counter=get(historyCounter);hs.replaceChildren(hs.ownerDocument.createTextNode(labels.history+' '));if(counter)hs.append(counter)}
    if(form&&onCode)form.onsubmit=e=>{e.preventDefault();onCode(input?.value||'')};
    function render(a=store?.view){
      if(store&&historyHost)store.renderHistory({host:historyHost,counter:historyCounter,...historyOptions});
      const n=a&&store?store.count(a):0,total=a?.entries.length||0;
      if(st){st.hidden=!a;st.textContent=progressText(a,n)}
      for(const el of [f,f?null:b])if(el){el.hidden=!a||!!a.finishedAt;el.disabled=!a||!!a.finishedAt||n!==total}
      if(f&&b)b.hidden=true;
      if(c)c.hidden=!a;if(rp)rp.hidden=!a?.finishedAt;
    }
    return {render};
  }
  return {renderHistoryRows,mountControls,progressText};
};
