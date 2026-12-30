/* Independent TrainerVariants storage module. Assembled by tools/build-trainer-variants.cjs. */
module.exports=function(root,labels,schema,operations,renderHistoryRows){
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
};
