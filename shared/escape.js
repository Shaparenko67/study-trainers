/* Shared trainer infrastructure. Keep subject-specific semantics in adapters. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerEscape=api;
})(typeof window==='object'?window:null,function(root){
  'use strict';
  // Encode text for insertion into HTML. Preserve the legacy text-only variants
  // where output strings, rather than DOM rendering, are part of the contract.
  const entities=Object.freeze({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'});
  const encode=(value,pattern)=>String(value??'').replace(pattern,c=>entities[c]);
  const html=value=>encode(value,/[&<>"']/g);
  const text=value=>encode(value,/[&<>]/g);
  const doubleQuoted=value=>encode(String(value),/[&<>"]/g);
  return Object.freeze({html,text,doubleQuoted});
});
