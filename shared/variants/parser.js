/* Independent TrainerVariants parser module. Assembled by tools/build-trainer-variants.cjs. */
module.exports=function(){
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
};
