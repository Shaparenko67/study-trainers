/* Shared trainer infrastructure. Keep subject-specific semantics in adapters. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerStorage=api;
})(typeof window==='object'?window:null,function(root){
  'use strict';
  // Canonical data may sync; navigation and variant history are local.
  // Never catch writes to canonical storage here: adapters must handle quota,
  // conflicts and rollback without silently discarding previous progress.
  const synced=(env=root)=>env.TrainerSync??env.localStorage;
  function readJSON(storage,key,fallback){
    const raw=storage.getItem(key);return raw?JSON.parse(raw):fallback;
  }
  function writeJSON(storage,key,value){storage.setItem(key,JSON.stringify(value))}
  // All records change or none does: [{key,text,copy},...]. After a refusal storage holds exactly what it
  // held before, another tab's changes included, and TrainerSync remembers nothing about the attempt.
  // A damaged record cannot be merged: its text goes to `copy` and it is replaced as a whole.
  function writeAll(entries,env){
    const local=env.localStorage,sync=env.TrainerSync,put=(key,from,to)=>{if(to===null)local.removeItem(key);else if(to!==from)local.setItem(key,to)};
    const writes=entries.map(item=>({...item,before:local.getItem(item.key),after:(sync&&!item.copy?sync.combine(item.key,item.text):item.text)??null})),started=[];
    try{
      for(const item of writes){started.push(item);if(item.copy)local.setItem(item.copy,item.before);put(item.key,item.before,item.after)}
    }catch(cause){
      let lost=false;
      // Backwards every step returns to a state that has already fitted into the storage.
      for(const {key,text,copy,before,after} of started.reverse())try{
        if(local.getItem(key)===after)put(key,after,before);
        if(copy)local.removeItem(copy);
      }catch{lost=true;sync?.accept(key,text,false)} // so that the page's next save of this record is written as is
      throw Object.assign(Error('Records were not replaced',{cause}),{lost});
    }
    for(const {key,text,before,after} of writes)sync?.accept(key,text,before!==after);
  }
  // A saved value that cannot be read is not an empty one. Ordinary writes leave it
  // alone; only an explicit reset or import replaces it, keeping a local copy.
  const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  // The listed fields are absent or plain objects too: JSON drops named keys of an array.
  const shape=(...fields)=>value=>plain(value)&&fields.every(field=>value[field]==null||plain(value[field]));
  function guarded(key,{env=root,valid=plain,now=Date.now}={}){
    function inspect(raw){
      if(raw===null||raw==='')return {empty:true};
      let value;try{value=JSON.parse(raw)}catch{return {damaged:true}}
      return value===null?{empty:true}:valid(value)?{value}:{damaged:true};
    }
    // Past TrainerSync on purpose: its getItem() also moves the base used to merge tabs.
    function damaged(){try{return Boolean(inspect(env.localStorage.getItem(key)).damaged)}catch{return false}}
    function read(fallback){const found=inspect(synced(env).getItem(key));return found.empty||found.damaged?fallback:found.value}
    function write(value){
      if(damaged())throw Error('Сохранённые данные повреждены, запись не заменена.');
      writeJSON(synced(env),key,value);
    }
    const entry=value=>({key,text:JSON.stringify(value),copy:damaged()?key+':damaged:'+now():null});
    const replace=value=>writeAll([entry(value)],env);
    return Object.freeze({read,write,replace,entry,damaged});
  }
  // Several records change together or not at all: [[store,value],...].
  const replaceAll=(changes,env=root)=>writeAll(changes.map(([store,value])=>store.entry(value)),env);
  function position(key,env=root){
    function read(){try{const p=readJSON(env.localStorage,key,{});return p&&typeof p==='object'&&!Array.isArray(p)?p:{}}catch{return {}}}
    function save(field,value){try{writeJSON(env.localStorage,key,{...read(),[field]:value});return true}catch{return false}}
    return Object.freeze({read,save});
  }
  return Object.freeze({synced,readJSON,writeJSON,plain,shape,guarded,replaceAll,position});
});
