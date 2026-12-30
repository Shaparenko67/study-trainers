/* Independent TrainerVariants operations module. Assembled by tools/build-trainer-variants.cjs. */
module.exports=function(schema){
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
};
