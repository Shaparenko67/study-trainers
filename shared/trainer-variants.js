/* GENERATED from shared/variants/*.js; run node tools/build-trainer-variants.cjs. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerVariants=api;
})(typeof window==='object'?window:globalThis,function(root){
  'use strict';
  const labels=(typeof module==='object'&&module.exports?require('./labels.js'):root.TrainerLabels).variant;
  const element=(typeof module==='object'&&module.exports?require('./dom.js'):root.TrainerDom).resolveId;
  const schema=(function(){
  'use strict';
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
  return {errors,entryKey,empty,isObject,validEntry,validAttempt,normalize,parse};
})();
  const operations=(function(schema){
  'use strict';
  const {isObject,validAttempt}=schema;
  // Each browser tab appends one immutable operation, instead of overwriting one
  // shared snapshot. The old storage key remains a readable migration source.
  // Operations are deliberately retained: without exclusive compaction, deleting
  // any operation risks losing a concurrent or sleeping tab's work.
  const copy=x=>JSON.parse(JSON.stringify(x));
  const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const own=(o,k)=>Object.hasOwn(o,k);
  const attempts=s=>[s.active,...s.paused,...s.completed].filter(Boolean);
  function diffFields(before,after,path=[],out=[]){
    if(equal(before,after))return out;
    if(isObject(before)&&isObject(after)){
      for(const k of new Set([...Object.keys(before),...Object.keys(after)])){
        if(['__proto__','prototype','constructor'].includes(k))continue;
        diffFields(before[k],after[k],path.concat(k),out);
      }
    }else out.push(after===undefined?{path,del:true}:{path,value:copy(after)});
    return out;
  }
  function applyFields(target,fields){
    for(const f of fields){
      if(!Array.isArray(f.path)||!f.path.length||f.path.some(k=>typeof k!=='string'||['__proto__','prototype','constructor'].includes(k)))throw Error('Неверная запись истории вариантов.');
      let o=target;
      for(const k of f.path.slice(0,-1)){if(!isObject(o[k]))o[k]={};o=o[k]}
      const k=f.path.at(-1);
      if(f.del)delete o[k];else o[k]=copy(f.value);
    }
  }
  function makeOperation(before,after){
    const previous=new Map(attempts(before).map(a=>[a.id,a])),next=new Map(attempts(after).map(a=>[a.id,a]));
    const creates=[],patches=[],deletes=[];
    for(const [id,a] of next){
      if(!previous.has(id))creates.push(copy(a));
      else {const fields=diffFields(previous.get(id),a);if(fields.length)patches.push({id,fields})}
    }
    for(const id of previous.keys())if(!next.has(id))deletes.push(id);
    const from=before.active?.id??null,to=after.active?.id??null;
    const selection=from!==to?{from,to}:null;
    const viewClosed=before.viewClosed!==after.viewClosed?!!after.viewClosed:undefined;
    return {creates,patches,deletes,selection,...(viewClosed===undefined?{}:{viewClosed})};
  }
  function replay(base,operations){
    const records=new Map(attempts(base).map(a=>[a.id,copy(a)]));
    const deleted=new Set();let active=base.active?.id??null,viewClosed=base.viewClosed;
    for(const op of operations){
      if(!isObject(op)||op.version!==1||!Array.isArray(op.creates)||!Array.isArray(op.patches)||!Array.isArray(op.deletes))throw Error('Неверная запись истории вариантов.');
      for(const id of op.deletes){if(typeof id!=='string')throw Error('Неверный ID варианта.');deleted.add(id);records.delete(id);if(active===id)active=null}
      for(const a of op.creates){
        if(!validAttempt(a))throw Error('Неверный формат варианта.');
        if(!deleted.has(a.id)&&!records.has(a.id))records.set(a.id,copy(a));
      }
      for(const p of op.patches){
        if(!isObject(p)||typeof p.id!=='string'||!Array.isArray(p.fields))throw Error('Неверная запись варианта.');
        const a=records.get(p.id);
        // A stale tab cannot edit a completed or deleted attempt.
        if(a&&!a.finishedAt&&!deleted.has(p.id)){applyFields(a,p.fields);if(!validAttempt(a))throw Error('Неверная запись варианта.');if(a.finishedAt){records.delete(p.id);records.set(p.id,a)}}
      }
      if(op.selection){
        const {from,to}=op.selection;
        if(to!==null){if(records.has(to)&&!records.get(to).finishedAt){
          const previous=records.get(active);if(previous&&!previous.finishedAt&&active!==to){records.delete(active);records.set(active,previous)}
          active=to;viewClosed=false
        }}
        else if(active===from){const previous=records.get(active);if(previous&&!previous.finishedAt){records.delete(active);records.set(active,previous)}active=null}
      }
      if(active&&records.get(active)?.finishedAt)active=null;
      if(typeof op.viewClosed==='boolean'&&(!op.selection||op.selection.to!==null||active===null))viewClosed=op.viewClosed;
    }
    const a=records.get(active)||null,paused=[],completed=[];
    for(const item of records.values())if(item.finishedAt)completed.push(item);else if(item!==a)paused.push(item);
    // Keep legacy history order and unknown top-level metadata.
    return {...base,active:a,paused,completed,...(viewClosed===undefined?{}:{viewClosed})};
  }
  return {copy,equal,own,attempts,makeOperation,replay};
})(schema);
  const controls=(function(labels,element){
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
})(labels,element);
  const storage=(function(root,labels,schema,operations,renderHistoryRows){
  'use strict';
  const {entryKey,empty,validEntry,normalize,parse}=schema;
  const {attempts,copy,equal,own,makeOperation,replay}=operations;
  function create(options){
    const {slug,resolveEntry,codeFor,createExtra=()=>({}),uid=()=>root.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),
      now=Date.now,onStorageError=()=>{},strictStorage=true,identityKey=options.entryKey||entryKey}=options;
    const keyOf=options.entryKey||entryKey;
    if(!/^[a-z0-9-]+$/.test(slug)||typeof resolveEntry!=='function'||typeof codeFor!=='function')throw Error('TrainerVariants: missing adapter');
    const storageKey='trainer-ticket-history-v1:'+slug;
    const state=empty(),listeners=new Set();
    let view=null,storageAvailable=true,storage,corrupt=false,lastRaw=null,baseline=empty();
    const migrationKey=storageKey+':baseline',opPrefix=storageKey+':op:';
    const operationId=()=>root.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
    // A real Storage supports key()/length; injected legacy stores may only expose get/set.
    const usesJournal=()=>typeof storage?.key==='function'&&Number.isInteger(storage.length);
    try{storage=options.storage===undefined?root.localStorage:options.storage}catch(e){storageAvailable=false;onStorageError(e)}
    function notifyError(e){storageAvailable=false;onStorageError(e)}
    function all(){return [state.active,...state.paused,...state.completed].filter(Boolean)}
    function find(id){return all().find(a=>a.id===id)||null}
    // What the history holds now, without touching the state in memory.
    function stored(id){try{return attempts(readJournal().next).find(a=>a.id===id)||null}catch{return null}}
    function readJournal(){
      const migrated=storage.getItem(migrationKey),legacy=storage.getItem(storageKey);
      const raw=migrated??legacy;
      const base=raw===null?empty():normalize(JSON.parse(raw));
      const keys=[];
      // No automatic compaction: keys are immutable and may be appended by other tabs.
      for(let i=0;i<storage.length;i++){const k=storage.key(i);if(k?.startsWith(opPrefix))keys.push(k)}
      keys.sort();
      const ops=keys.map(k=>JSON.parse(storage.getItem(k)));
      return {base,raw,migrated,keys,next:replay(base,ops)};
    }
    function reconcile(next){
      const viewId=view?.id,previous=new Map(all().map(a=>[a.id,a]));
      // Render handlers and the timer retain attempt references; keep objects alive.
      const retain=a=>{
        if(!a)return null;
        const old=previous.get(a.id);
        if(!old)return a;
        for(const k of Object.keys(old))if(!own(a,k))delete old[k];
        Object.assign(old,a);return old;
      };
      const updated={...next,active:retain(next.active),paused:next.paused.map(retain),completed:next.completed.map(retain)};
      for(const k of Object.keys(state))if(!own(updated,k))delete state[k];
      Object.assign(state,updated);view=viewId?find(viewId):null;
      baseline=copy(next);
    }
    function reload(){
      if(!storage)return false;
      try{
        const raw=usesJournal()?null:storage.getItem(storageKey);
        const next=usesJournal()?readJournal().next:raw===null?empty():normalize(JSON.parse(raw));
        reconcile(next);storageAvailable=true;corrupt=false;lastRaw=raw;return true;
      }catch(e){corrupt=true;notifyError(e);return false}
    }
    function save({verify=false}={}){
      if(corrupt||!storage){if(storageAvailable)notifyError(Error('Хранилище недоступно.'));return false}
      let appended=false;
      try{
        if(!usesJournal()){
          const raw=JSON.stringify(state);storage.setItem(storageKey,raw);lastRaw=raw;baseline=copy(state);storageAvailable=true;return true;
        }
        const op=makeOperation(baseline,state);
        const latest=readJournal();
        if(!op.creates.length&&!op.patches.length&&!op.deletes.length&&!op.selection&&!own(op,'viewClosed')){
          reconcile(latest.next);storageAvailable=true;return true;
        }
        if(latest.migrated===null)storage.setItem(migrationKey,JSON.stringify(latest.base));
        const last=latest.keys.at(-1),clock=last?Number(last.slice(opPrefix.length).split(':')[0])+1:1;
        if(!Number.isSafeInteger(clock))throw Error('Неверная версия истории вариантов.');
        const opKey=opPrefix+String(clock).padStart(16,'0')+':'+operationId();
        storage.setItem(opKey,JSON.stringify({version:1,...op}));appended=true;
        // Re-read after the atomic append. Other writers cannot erase this operation.
        const merged=readJournal().next;
        reconcile(merged);storageAvailable=true;
        if(verify){
          for(const {id,fields} of op.patches){
            const target=find(id);
            if(!target||fields.some(f=>{
              const actual=f.path.reduce((o,k)=>o?.[k],target);
              return !equal(actual,f.del?undefined:f.value);
            }))return false;
          }
        }
        return true;
      }catch(e){
        // The append itself is durable even if a subsequent read failed; a
        // caller must not compensate canonical state for a committed operation.
        notifyError(e);
        if(appended){baseline=copy(state);return true}
        return false;
      }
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
      if(usesJournal()&&!reload()&&strictStorage)return failure;
      const old=JSON.stringify(state),previous=view?.id;
      const result=change();
      if(save()||!strictStorage)return result;
      reconcile(JSON.parse(old));view=previous?find(previous):null;return failure;
    }
    function pauseActive(){
      if(!state.active)return null;
      const a=state.active;state.paused=state.paused.filter(x=>x.id!==a.id);state.paused.push(a);state.active=null;
      return a;
    }
    function pause(){const id=state.active?.id;return id?transaction(()=>state.active?.id===id?pauseActive():null):null}
    function activate(a){
      if(!a||!validEntries(a.entries))return null;
      const existing=find(a.id)===a,id=a.id;
      return transaction(()=>{
        if(existing){a=find(id);if(!a)return null}
        if(!a.finishedAt&&state.active?.id!==a.id){
          pauseActive();state.paused=state.paused.filter(x=>x.id!==a.id);state.active=a;
        }
        view=a;state.viewClosed=false;return a;
      });
    }
    // Opening by id must never silently create an attempt; this matters for stale back/forward entries.
    function open(idOrAttempt){
      if(usesJournal()&&!reload()&&strictStorage)return null;
      return activate(find(typeof idOrAttempt==='string'?idOrAttempt:idOrAttempt?.id))
    }
    function setView(a){changing();view=a?find(typeof a==='string'?a:a.id):null;return view}
    function start(entries,{source='code',fresh=false,preferredId=null}={}){
      if(!validEntries(entries))return null;
      if(usesJournal()&&!reload()&&strictStorage)return null;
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
      if(usesJournal()&&!reload()&&strictStorage)return false;
      const a=find(id);
      if(!a)return false;
      if(confirm&&!(options.confirm||root.confirm)?.call(root,labels.confirmDelete))return false;
      // A confirmation dialog may stay open while a second tab adds or grades an attempt.
      // Refresh only if another writer actually changed persisted state.
      try{if(storage&&(usesJournal()||storage.getItem(storageKey)!==lastRaw)){changing();if(!reload()&&strictStorage)return false}}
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
      if(usesJournal()&&!reload()&&strictStorage)return null;
      const a=view;
      if(!a||a.finishedAt||state.active?.id!==a.id||count(a)!==a.entries.length)return null;
      return transaction(()=>{
        if(!view||view.id!==a.id||view.finishedAt||state.active?.id!==a.id||count(view)!==view.entries.length)return null;
        a.finishedAt=now();state.active=null;state.paused=state.paused.filter(x=>x.id!==a.id);
        state.completed=state.completed.filter(x=>x.id!==a.id);state.completed.push(a);return a;
      });
    }
    function repeat(){if(usesJournal()&&!reload()&&strictStorage)return null;const a=view;return a?start(a.entries,{source:a.source||'code',fresh:true}):null}
    function restore(id){
      const a=open(id);
      if(!a)setView(null);
      return a;
    }
    function unavailableEntries(a){return (a?.entries||[]).filter(e=>!resolveEntry(e))}
    // Synchronous compensation, not a multi-key transaction: adapter callbacks must
    // use their existing conflict-aware canonical store and rollback only their
    // own change. A browser crash between separate keys is not atomic.
    function commitGrade({applyCanonical,rollbackCanonical,change}={}){
      const id=view?.id;
      if(!id||typeof applyCanonical!=='function'||typeof rollbackCanonical!=='function'||typeof change!=='function')return false;
      if(!reload()||view?.id!==id||view.finishedAt||state.active?.id!==id)return false;
      const old=copy(state);let receipt,applied=false;
      try{
        receipt=applyCanonical();
        if(receipt===false)return false;
        applied=true;
        if(change(view,receipt)===false)throw Error('Не удалось изменить оценку варианта.');
        if(!save({verify:true}))throw Error('Не удалось сохранить оценку варианта.');
        return true;
      }catch(e){
        // Re-read durable history instead of restoring over another writer.
        if(!reload())reconcile(old);
        if(applied)try{if(rollbackCanonical(receipt)===false)notifyError(Error('Не удалось отменить изменение прогресса.'))}catch(err){notifyError(err)}
        notifyError(e);return false;
      }
    }
    function renderHistory(opts){
      return renderHistoryRows({...opts,attempts:all(),count,summary,unavailableEntries,
        codeFor:opts.codeFor||((a)=>a.code),
        onOpen:opts.onOpen||((id)=>open(id)),
        onDelete:opts.onDelete||((id)=>remove(id)),
        onRepeat:opts.onRepeat||((id)=>{open(id);repeat()})});
    }
    reload();
    return {storageKey,state,get view(){return view},get storageAvailable(){return storageAvailable},
      all,find,stored,reload,save,count,grades,summary,start,open,pause,close,remove,complete,repeat,commitGrade,unavailableEntries,
      parse:(raw,opts)=>parse(raw,{codeFor,duplicateKey:identityKey,...opts}),renderHistory,setView,restore,beforeChange};
  }
  return {create};
})(root,labels,schema,operations,controls.renderHistoryRows);
  const navigation=(function(root){
  'use strict';
  function replaceTicketURL(a,{history=root.history,location=root.location,stateKey,codeFor=a=>a.code}={}){
    if(!history||!location)return false;
    try{
      const url=new URL(location.href),state={...history.state};
      if(a){url.searchParams.set('ticket',codeFor(a));if(stateKey)state[stateKey]=a.id}
      else{url.searchParams.delete('ticket');if(stateKey)delete state[stateKey]}
      history.replaceState(state,'',url);return true;
    }catch{return false}
  }
  return {replaceTicketURL};
})(root);
  const timer=(function(root){
  'use strict';
  function createTimer({store,now=()=>root.performance.now(),durationMinutes=()=>60,onTick=()=>{}}){
    let run=null;
    const current=()=>store.view;
    const validDuration=n=>[45,60,90].includes(Number(n))?Number(n):60;
    const duration=a=>validDuration(a?.durationMinutes??(typeof durationMinutes==='function'?durationMinutes():durationMinutes))*60000;
    const saved=a=>Math.min(duration(a),Math.max(0,Number(a?.timerElapsedMs)||0));
    const elapsed=(a=current())=>a?Math.min(duration(a),Math.max(saved(a),run?.attempt===a?run.baseElapsed+Math.max(0,now()-run.since):0)):0;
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
      run={attempt:a,since:now(),baseElapsed:saved(a)};store.save();tick();return true;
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
  return {createTimer};
})(root);
  const {normalize,parse,errors,entryKey}=schema;
  return {create:storage.create,normalize,parse,labels,errors,entryKey,...controls,...navigation,...timer};
});
