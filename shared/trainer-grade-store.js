/* Conflict-aware shared grade transitions. Persistence codecs and legacy formats stay in subjects. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerGradeStore=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  // Snapshot values are JSON-compatible; undefined is the absence of a mark.
  const copy=value=>value===undefined?undefined:JSON.parse(JSON.stringify(value));
  function normalized(value){
    if(Array.isArray(value))return value.map(normalized);
    if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,normalized(value[k])]));
    return value;
  }
  const same=(a,b)=>JSON.stringify(normalized(a))===JSON.stringify(normalized(b));
  function signature(records,predicate=()=>true){
    return JSON.stringify(Object.entries(records||{}).filter(([key,record])=>predicate(record,key)).sort(([a],[b])=>a.localeCompare(b)));
  }
  function create({read,write,equal=same,onError=()=>{}}={}){
    if(typeof read!=='function'||typeof write!=='function')throw TypeError('TrainerGradeStore: missing adapter');
    function snapshot(key){return copy(read(key))}
    function commit(key,value,options={}){
      try{
        const before=snapshot(key),after=copy(value);
        if(Object.hasOwn(options,'expected')&&!equal(before,options.expected))return false;
        const changed=!equal(before,after);
        if(changed&&write(key,copy(after),copy(before))!==true)return false;
        return {key,before,after,changed,meta:options.meta};
      }catch(error){onError(error);return false}
    }
    // Compensation restores only the receipt's own transition, never a later
    // canonical mark. Persistent revision-aware undo may use commit() with
    // a freshly minted revision and expected receipt.after instead.
    function rollback(receipt){
      if(!receipt||!Object.hasOwn(receipt,'key')||!Object.hasOwn(receipt,'before')||!Object.hasOwn(receipt,'after'))return false;
      return Boolean(commit(receipt.key,receipt.before,{expected:receipt.after}));
    }
    return Object.freeze({snapshot,commit,rollback,undo:rollback});
  }
  function commitVariant(store,transition){return store.commitGrade(transition)}
  return Object.freeze({create,same,signature,commitVariant});
});
