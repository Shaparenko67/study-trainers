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
  // A saved value that cannot be read is not an empty one. Ordinary writes leave it
  // alone; only an explicit reset or import replaces it, keeping a local copy.
  const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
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
    function replace(value){
      if(!damaged())return writeJSON(synced(env),key,value);
      const copy=key+':damaged:'+now();
      env.localStorage.setItem(copy,synced(env).getItem(key));
      try{writeJSON(synced(env),key,value)}catch(error){env.localStorage.removeItem(copy);throw error}
    }
    return Object.freeze({read,write,replace,damaged});
  }
  function position(key,env=root){
    function read(){try{const p=readJSON(env.localStorage,key,{});return p&&typeof p==='object'&&!Array.isArray(p)?p:{}}catch{return {}}}
    function save(field,value){try{writeJSON(env.localStorage,key,{...read(),[field]:value});return true}catch{return false}}
    return Object.freeze({read,save});
  }
  return Object.freeze({synced,readJSON,writeJSON,guarded,position});
});
