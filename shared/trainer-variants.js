/* Shared attempt metadata and controls. Subject adapters own banks, grading, error journals and card rendering. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerVariants=api;
})(typeof window==='object'?window:globalThis,function(root){
  'use strict';
  const labels=Object.freeze({
    random:'Новый вариант',code:'Открыть по коду',history:'История вариантов',codeDisclosure:'Код варианта',
    open:'Открыть',resume:'Продолжить',delete:'Удалить',close:'Закрыть вариант',
    complete:'Завершить вариант',repeat:'Повторить',unfinished:'Незавершённые',finished:'Завершённые',
    empty:'Пока нет вариантов.',emptyCurrent:'Нет открытого варианта. Создай новый или продолжи сохранённый.',
    confirmDelete:'Удалить вариант из истории? Оценки карточек и журнал ошибок сохранятся.',
    grades:['Не получилось','С подсказкой','Самостоятельно']
  });
  const errors=Object.freeze({
    size:'Укажи от 1 до 30 уникальных карточек.',
    unknown:'Неизвестный номер карточки. Проверь код варианта.',
    duplicate:'Карточки в варианте не должны повторяться.'
  });
  const entryKey=e=>e.kind+':'+e.id;
  const empty=()=>({version:1,active:null,paused:[],completed:[]});
  const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
  const validEntry=e=>isObject(e)&&typeof e.kind==='string'&&['number','string'].includes(typeof e.id);
  const validAttempt=a=>isObject(a)&&typeof a.id==='string'&&typeof a.code==='string'&&Number.isFinite(a.startedAt)&&
    Array.isArray(a.entries)&&a.entries.length>0&&a.entries.length<=30&&a.entries.every(validEntry)&&isObject(a.results);
  // Preserve unknown metadata, subject-specific input fields and legacy stored code verbatim.
  // Never drop or overwrite unreadable persisted data; canonical-bank validation happens on opening.
  function normalize(saved){
    if(!isObject(saved)||saved.version!==1||!Array.isArray(saved.paused??[])||!Array.isArray(saved.completed)||
      (saved.active!=null&&!validAttempt(saved.active))||
      [...(saved.paused??[]),...saved.completed].some(a=>!validAttempt(a)))throw Error('Неверный формат истории вариантов.');
    const seen=new Set(),paused=[],completed=[];
    // A completed copy wins over an unfinished duplicate left by an interrupted legacy write.
    for(const a of saved.completed)if(!seen.has(a.id)){completed.push(a);seen.add(a.id)}
    const active=saved.active&&!seen.has(saved.active.id)&&!saved.active.finishedAt?saved.active:null;
    if(active)seen.add(active.id);
    if(saved.active?.finishedAt&&!seen.has(saved.active.id)){completed.push(saved.active);seen.add(saved.active.id)}
    for(const a of saved.paused??[])if(!seen.has(a.id)){(a.finishedAt?completed:paused).push(a);seen.add(a.id)}
    return {...saved,version:1,active,paused,completed};
  }
  function parse(raw,{resolveToken,validateTokens,duplicateKey=entryKey,codeFor=entries=>entries.map(e=>e.id).join('-'),errors:custom={}}={}){
    const messages={...errors,...custom},value=String(raw??'').trim().toUpperCase();
    const tokens=value?value.split(/[\s,-]+/u):[];
    if(!value||value.length>512||tokens.length<1||tokens.length>30||tokens.some(t=>!t))throw Error(messages.size);
    if(validateTokens){const verdict=validateTokens(tokens);if(typeof verdict==='string'&&verdict)throw Error(verdict);if(verdict===false)throw Error(messages.unknown)}
    const entries=[],seen=new Set();
    for(const token of tokens){
      const e=resolveToken(token);
      if(!validEntry(e))throw Error(messages.unknown);
      const key=duplicateKey(e);
      if(seen.has(key))throw Error(messages.duplicate);
      seen.add(key);entries.push(e);
    }
    return {entries,code:codeFor(entries)};
  }
  function create(options){
    const {slug,resolveEntry,codeFor,createExtra=()=>({}),uid=()=>root.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),
      now=Date.now,onStorageError=()=>{},strictStorage=true,identityKey=options.entryKey||entryKey}=options;
    const keyOf=options.entryKey||entryKey;
    if(!/^[a-z0-9-]+$/.test(slug)||typeof resolveEntry!=='function'||typeof codeFor!=='function')throw Error('TrainerVariants: missing adapter');
    const storageKey='trainer-ticket-history-v1:'+slug;
    const state=empty(),listeners=new Set();
    let view=null,storageAvailable=true,storage,corrupt=false,lastRaw=null;
    try{storage=options.storage===undefined?root.localStorage:options.storage}catch(e){storageAvailable=false;onStorageError(e)}
    function notifyError(e){storageAvailable=false;onStorageError(e)}
    function all(){return [state.active,...state.paused,...state.completed].filter(Boolean)}
    function find(id){return all().find(a=>a.id===id)||null}
    function reload(){
      if(!storage)return false;
      const viewId=view?.id;
      try{
        const raw=storage.getItem(storageKey);
        const next=raw===null?empty():normalize(JSON.parse(raw));
        Object.keys(state).forEach(k=>delete state[k]);Object.assign(state,next);
        view=viewId?find(viewId):null;
        storageAvailable=true;corrupt=false;lastRaw=raw;return true;
      }catch(e){corrupt=true;notifyError(e);return false}
    }
    function save(){
      if(corrupt||!storage){if(storageAvailable)notifyError(Error('Хранилище недоступно.'));return false}
      try{const raw=JSON.stringify(state);storage.setItem(storageKey,raw);lastRaw=raw;storageAvailable=true;return true}
      catch(e){notifyError(e);return false}
    }
    function validEntries(entries){
      return Array.isArray(entries)&&entries.length>=1&&entries.length<=30&&entries.every(e=>validEntry(e)&&resolveEntry(e))&&
        new Set(entries.map(identityKey)).size===entries.length;
    }
    function grades(a){return (a?.entries||[]).map(e=>a.results?.[keyOf(e)]?.grade).filter(g=>[0,1,2].includes(g))}
    const count=a=>grades(a).length;
    function summary(a){const g=grades(a);return [2,1,0].map(n=>labels.grades[n]+': '+g.filter(x=>x===n).length).join(' · ')}
    function beforeChange(fn){listeners.add(fn);return ()=>listeners.delete(fn)}
    function changing(){for(const fn of listeners)fn()}
    // The timer is settled before snapshotting. Failed persistence rolls lifecycle metadata
    // back, unless an adapter explicitly supports an in-memory-only session.
    function transaction(change,failure=null){
      changing();
      const old=JSON.stringify(state),previous=view?.id;
      const result=change();
      if(save()||!strictStorage)return result;
      Object.keys(state).forEach(k=>delete state[k]);Object.assign(state,JSON.parse(old));
      view=previous?find(previous):null;return failure;
    }
    function pauseActive(){
      if(!state.active)return null;
      const a=state.active;state.paused=state.paused.filter(x=>x.id!==a.id);state.paused.push(a);state.active=null;
      return a;
    }
    function pause(){return state.active?transaction(pauseActive):null}
    function activate(a){
      if(!a||!validEntries(a.entries))return null;
      return transaction(()=>{
        if(!a.finishedAt&&state.active?.id!==a.id){
          pauseActive();state.paused=state.paused.filter(x=>x.id!==a.id);state.active=a;
        }
        view=a;state.viewClosed=false;return a;
      });
    }
    // Opening by id must never silently create an attempt; this matters for stale back/forward entries.
    function open(idOrAttempt){return activate(find(typeof idOrAttempt==='string'?idOrAttempt:idOrAttempt?.id))}
    function setView(a){changing();view=a?find(typeof a==='string'?a:a.id):null;return view}
    function start(entries,{source='code',fresh=false,preferredId=null}={}){
      if(!validEntries(entries))return null;
      const code=codeFor(entries);
      if(preferredId!=null){
        const preferred=find(preferredId);
        return preferred&&preferred.code===code&&!fresh?activate(preferred):null;
      }
      if(!fresh){
        const found=[state.active,...state.paused.slice().reverse()].find(a=>a?.code===code&&!a.finishedAt);
        if(found)return activate(found);
      }
      const a={...createExtra(entries),id:uid(),code,source,startedAt:now(),entries:entries.map(e=>({...e})),results:{}};
      return activate(a);
    }
    function close(){
      return transaction(()=>{
        const a=view;
        if(a&&!a.finishedAt&&state.active?.id===a.id)pauseActive();
        view=null;state.viewClosed=true;return a;
      });
    }
    function remove(id,{confirm=true}={}){
      const a=find(id);
      if(!a)return false;
      if(confirm&&!(options.confirm||root.confirm)?.call(root,labels.confirmDelete))return false;
      // A confirmation dialog may stay open while a second tab adds or grades an attempt.
      // Refresh only if another writer actually changed persisted state.
      try{if(storage&&storage.getItem(storageKey)!==lastRaw){changing();if(!reload()&&strictStorage)return false}}
      catch(e){notifyError(e);if(strictStorage)return false}
      if(!find(id))return false;
      return transaction(()=>{
        state.paused=state.paused.filter(x=>x.id!==id);state.completed=state.completed.filter(x=>x.id!==id);
        if(state.active?.id===id)state.active=null;
        if(view?.id===id){view=null;state.viewClosed=true}
        return true;
      },false);
    }
    function complete(){
      const a=view;
      if(!a||a.finishedAt||state.active?.id!==a.id||count(a)!==a.entries.length)return null;
      return transaction(()=>{
        a.finishedAt=now();state.active=null;state.paused=state.paused.filter(x=>x.id!==a.id);
        state.completed=state.completed.filter(x=>x.id!==a.id);state.completed.push(a);return a;
      });
    }
    function repeat(){const a=view;return a?start(a.entries,{source:a.source||'code',fresh:true}):null}
    function restore(id){
      const a=open(id);
      if(!a)setView(null);
      return a;
    }
    function renderHistory(opts){
      return renderHistoryRows({...opts,attempts:all(),count,summary,
        codeFor:opts.codeFor||((a)=>a.code),
        onOpen:opts.onOpen||((id)=>open(id)),
        onDelete:opts.onDelete||((id)=>remove(id)),
        onRepeat:opts.onRepeat||((id)=>{open(id);repeat()})});
    }
    reload();
    return {storageKey,state,get view(){return view},get storageAvailable(){return storageAvailable},
      all,find,reload,save,count,grades,summary,start,open,pause,close,remove,complete,repeat,
      parse:(raw,opts)=>parse(raw,{codeFor,duplicateKey:identityKey,...opts}),renderHistory,setView,restore,beforeChange};
  }
  const element=(value,doc=root.document)=>typeof value==='string'?doc.getElementById(value):value;
  function renderHistoryRows({host,counter,attempts,count,summary,codeFor,onOpen,onDelete,onRepeat,repeatCompleted=false}){
    host=element(host);counter=element(counter);
    if(!host)return;
    const doc=host.ownerDocument;
    const rows=[...new Map(attempts.map(a=>[a.id,a])).values()].sort((a,b)=>(b.finishedAt||b.startedAt)-(a.finishedAt||a.startedAt));
    if(counter)counter.textContent='('+rows.length+')';
    host.replaceChildren();
    function make(tag,classname,txt){const el=doc.createElement(tag);if(classname)el.className=classname;if(txt!==undefined)el.textContent=txt;return el}
    function button(text,fn,id,name){const b=make('button','btn',text);b.type='button';b.dataset[name]=id;b.addEventListener('click',()=>fn(id));return b}
    for(const [title,group] of [[labels.unfinished,rows.filter(a=>!a.finishedAt)],[labels.finished,rows.filter(a=>a.finishedAt)]]){
      if(!group.length)continue;
      host.append(make('h3','trainer-variant-history-heading',title));
      for(const a of group){
        const row=make('div','ticket-history-entry trainer-variant-history-row');row.dataset.attemptId=a.id;
        const info=make('div','trainer-variant-history-info');
        info.append(make('code','ticket-history-code',codeFor(a)),
          make('div','muted trainer-variant-history-meta',new Date(a.finishedAt||a.startedAt).toLocaleString('ru-RU')+' · '+count(a)+'/'+a.entries.length+' оценено'));
        if(a.finishedAt)info.append(make('div','muted trainer-variant-history-meta',summary(a)));
        const actions=make('div','ticket-history-actions trainer-variant-history-actions');
        actions.append(button(a.finishedAt?labels.open:labels.resume,onOpen,a.id,'ticketResume'));
        if(a.finishedAt&&repeatCompleted)actions.append(button(labels.repeat,onRepeat,a.id,'ticketRepeat'));
        actions.append(button(labels.delete,onDelete,a.id,'ticketDelete'));
        row.append(info,actions);host.append(row);
      }
    }
    if(!rows.length)host.append(make('p','muted',labels.empty));
  }
  // Existing subject controls can keep their IDs and layout; shared wiring and labels remain identical.
  function mountControls({random,codeForm,codeInput,codeButton,codeSummary,historySummary,historyCounter,close,complete,repeat,
    bottomComplete,onRandom,onCode,onClose,onComplete,onRepeat,historyHost,store,historyOptions={},status}={}){
    const get=element,r=get(random),form=get(codeForm),input=get(codeInput),submit=get(codeButton),hs=get(historySummary),
      c=get(close),f=get(complete),b=get(bottomComplete),rp=get(repeat),st=get(status);
    function wire(el,label,fn){if(!el)return;el.textContent=label;if(fn)el.onclick=e=>{e.preventDefault();fn(e)}}
    wire(r,labels.random,onRandom);wire(submit,labels.open);wire(get(codeSummary),labels.codeDisclosure);
    wire(c,labels.close,onClose);wire(f,labels.complete,onComplete);wire(b,labels.complete,onComplete);wire(rp,labels.repeat,onRepeat);
    if(hs){const counter=get(historyCounter);hs.replaceChildren(hs.ownerDocument.createTextNode(labels.history+' '));if(counter)hs.append(counter)}
    if(form&&onCode)form.onsubmit=e=>{e.preventDefault();onCode(input?.value||'')};
    function render(a=store?.view){
      if(store&&historyHost)store.renderHistory({host:historyHost,counter:historyCounter,...historyOptions});
      const n=a&&store?store.count(a):0,total=a?.entries.length||0;
      if(st){st.hidden=!a;st.textContent=a?(a.finishedAt?'Вариант завершён · '+(store?.summary(a)||''):'Оценено '+n+' из '+total):''}
      for(const el of [f,b])if(el){el.hidden=!a||!!a.finishedAt;el.disabled=!a||!!a.finishedAt||n!==total}
      if(c)c.hidden=!a;if(rp)rp.hidden=!a?.finishedAt;
    }
    return {render};
  }
  function replaceTicketURL(a,{history=root.history,location=root.location,stateKey,codeFor=a=>a.code}={}){
    if(!history||!location)return false;
    try{
      const url=new URL(location.href),state={...history.state};
      if(a){url.searchParams.set('ticket',codeFor(a));if(stateKey)state[stateKey]=a.id}
      else{url.searchParams.delete('ticket');if(stateKey)delete state[stateKey]}
      history.replaceState(state,'',url);return true;
    }catch{return false}
  }
  function createTimer({store,now=()=>root.performance.now(),durationMinutes=()=>60,onTick=()=>{}}){
    let run=null;
    const current=()=>store.view;
    const validDuration=n=>[45,60,90].includes(Number(n))?Number(n):60;
    const duration=a=>validDuration(a?.durationMinutes??(typeof durationMinutes==='function'?durationMinutes():durationMinutes))*60000;
    const saved=a=>Math.min(duration(a),Math.max(0,Number(a?.timerElapsedMs)||0));
    const elapsed=(a=current())=>a?Math.min(duration(a),saved(a)+(run?.attempt===a?Math.max(0,now()-run.since):0)):0;
    const remaining=(a=current())=>Math.max(0,duration(a)-elapsed(a));
    const active=a=>a&&!a.finishedAt&&store.state.active?.id===a.id;
    function status(a=current()){
      const running=run?.attempt===a,seconds=Math.ceil(remaining(a)/1000);
      if(a&&running&&!seconds){a.timerElapsedMs=duration(a);run=null;store.save()}
      if(!a)return {running:false,disabled:true,minutesDisabled:false,text:'',buttonText:'Запустить таймер',seconds:0};
      if(a.finishedAt)return {running:false,disabled:true,minutesDisabled:false,text:'Завершён',buttonText:'Запустить таймер',seconds};
      if(!a.timerStarted)return {running:false,disabled:false,minutesDisabled:false,text:'Таймер не запущен',buttonText:'Запустить таймер',seconds};
      if(!seconds)return {running:false,disabled:true,minutesDisabled:false,text:'0:00 — время вышло',buttonText:'Время вышло',seconds};
      return {running,disabled:false,minutesDisabled:running,text:Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+(running?'':' — пауза'),buttonText:running?'Пауза':'Продолжить таймер',seconds};
    }
    function tick(){const s=status();onTick(s);return s}
    function start(minutes){
      const a=current();
      if(!active(a)||run||root.document?.visibilityState==='hidden')return false;
      if(!a.timerStarted){a.durationMinutes=validDuration(minutes??a.durationMinutes??(typeof durationMinutes==='function'?durationMinutes():durationMinutes));a.timerElapsedMs=0;a.timerStarted=true}
      if(remaining(a)<=0)return false;
      run={attempt:a,since:now()};store.save();tick();return true;
    }
    function pause(){if(!run)return false;const a=run.attempt;a.timerElapsedMs=elapsed(a);run=null;store.save();tick();return true}
    function reset(){const a=current();if(!active(a))return false;pause();a.timerStarted=false;a.timerElapsedMs=0;store.save();tick();return true}
    function setDuration(n){const a=current();if(!active(a)||run)return false;a.durationMinutes=validDuration(n);a.timerElapsedMs=saved(a);store.save();tick();return true}
    const unsubscribe=store.beforeChange(pause);
    const visibility=()=>{if(root.document.visibilityState==='hidden')pause()};
    root.document?.addEventListener('visibilitychange',visibility);root.addEventListener?.('pagehide',pause);
    function dispose(){pause();unsubscribe();root.document?.removeEventListener('visibilitychange',visibility);root.removeEventListener?.('pagehide',pause)}
    return {start,pause,reset,setDuration,elapsed,remaining,status,tick,dispose,get running(){return !!run}};
  }
  return {create,normalize,parse,labels,errors,entryKey,renderHistoryRows,mountControls,replaceTicketURL,createTimer};
});
