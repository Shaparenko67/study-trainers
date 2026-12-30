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
  function position(key,env=root){
    function read(){try{const p=readJSON(env.localStorage,key,{});return p&&typeof p==='object'&&!Array.isArray(p)?p:{}}catch{return {}}}
    function save(field,value){try{writeJSON(env.localStorage,key,{...read(),[field]:value});return true}catch{return false}}
    return Object.freeze({read,save});
  }
  return Object.freeze({synced,readJSON,writeJSON,position});
});
