/* Shared trainer infrastructure. Keep subject-specific semantics in adapters. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerDom=api;
})(typeof window==='object'?window:null,function(root){
  'use strict';
  const byId=(id,doc=root?.document)=>doc?.getElementById(id);
  const query=(selector,doc=root?.document)=>doc?.querySelector(selector);
  const resolve=(value,doc=root?.document)=>typeof value==='string'?query(value,doc):value;
  const resolveId=(value,doc=root?.document)=>typeof value==='string'?byId(value,doc):value;
  return Object.freeze({byId,query,resolve,resolveId});
});
