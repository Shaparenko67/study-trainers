/* Common variant/application lifecycle. Subject adapters provide content, routing and UI callbacks. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerSession=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  function create({store,parseOptions={},render=()=>{},onError=()=>{},before=()=>{},after=()=>{},parseError='Не удалось открыть выбранный вариант.'}={}){
    if(!store||typeof store.start!=='function')throw TypeError('TrainerSession: missing store');
    // Keep existing view and attempt identity; no state or history is copied into another store.
    function run(operation,action,{alwaysRender=false,throwOnFailure=false,args=[]}={}){
      const ctx={operation,previous:store.view,args};
      let result;
      try{
        if(before(ctx)===false)return false;
        result=action();
        if(!result&&throwOnFailure)throw Error(parseError);
      }catch(error){onError(error,operation);return false}
      const event={...ctx,result,view:store.view};
      if(result||alwaysRender){render(event);after(event)}
      return result;
    }
    function start(entries,options={source:'random'}){return run('start',()=>store.start(entries,options),{args:[entries,options]})}
    function parse(raw,overrides={},startOptions={}){
      return run('parse',()=>{
        const {entries}=store.parse(raw,{...parseOptions,...overrides});
        return store.start(entries,{source:'code',...startOptions});
      },{throwOnFailure:true,args:[raw,overrides,startOptions]});
    }
    function open(id){return run('open',()=>store.open(id),{args:[id]})}
    function close(){return run('close',()=>store.close())}
    function remove(id,options){return run('remove',()=>store.remove(id,options),{args:[id,options]})}
    function complete(){return run('complete',()=>store.complete())}
    function repeat(id){return run('repeat',()=>{if(id&&!store.open(id))return false;return store.repeat()},{args:[id]})}
    function restore(id){return run('restore',()=>store.restore(id),{alwaysRender:true,args:[id]})}
    function setView(id){return run('setView',()=>store.setView(id),{alwaysRender:true,args:[id]})}
    return Object.freeze({store,start,parse,open,close,remove,complete,repeat,restore,setView});
  }
  return Object.freeze({create});
});
