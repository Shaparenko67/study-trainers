/* Differential-equations adapter: retain the existing synchronized v3 event journal
 * and legacy marker keys. Grade policy, receipts and conflict checking live in
 * TrainerGradeStore; this module only projects and persists a single card. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerDiffeqStorage=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
  function create({storage,eventKey,markerKey,data,markers,same}){
    const readJSON=(key,fallback)=>{
      const raw=storage.getItem(key),value=raw===null?fallback:JSON.parse(raw);
      if(!object(value))throw Error('Invalid grade storage object');
      return value;
    };
    const learning=()=>{const value=readJSON(eventKey,data);if(!object(value.events))throw Error('Invalid attempt journal');return value;};
    const legacy=()=>readJSON(markerKey,markers);
    const project=(id,book,old)=>{
      const attempts=Object.fromEntries(Object.entries(book.events).filter(([,e])=>e?.kind==='attempt'&&e.id===id));
      const marker=Object.hasOwn(old,id)?{present:true,value:old[id]}:{present:false};
      return {attempts,marker};
    };
    const read=id=>project(id,learning(),legacy());
    function replaceAttempts(id,book,attempts){
      const events=Object.fromEntries(Object.entries(book.events).filter(([,e])=>e?.kind!=='attempt'||e.id!==id));
      return {...book,events:{...events,...attempts}};
    }
    function replaceMarker(id,old,marker){
      const next={...old};
      if(marker.present)Object.defineProperty(next,id,{value:marker.value,writable:true,configurable:true,enumerable:true});else delete next[id];
      return next;
    }
    function refresh(){
      const book=learning(),old={...legacy()};
      Object.assign(data,book);
      // Preserve object identity used by trainer pickers and sync export.
      for(const key of Object.keys(markers))delete markers[key];
      Object.assign(markers,old);
    }
    function write(id,value,expected){
      let before,changedEvents=false,changedMarker=false;
      try{
        const book=learning(),old=legacy();before=project(id,book,old);
        if(!same(before,expected)||!object(value?.attempts)||!object(value?.marker))return false;
        changedEvents=!same(before.attempts,value.attempts);
        changedMarker=!same(before.marker,value.marker);
        if(changedEvents)storage.setItem(eventKey,JSON.stringify(replaceAttempts(id,book,value.attempts)));
        if(changedMarker)storage.setItem(markerKey,JSON.stringify(replaceMarker(id,old,value.marker)));
        if(!same(read(id),value))throw Error('Grade storage changed concurrently');
        refresh();return true;
      }catch{
        // Synchronous compensation of our own changed fields only. Another
        // tab may have saved independent notes, settings or card results.
        if(before){
          try{
            const book=learning(),old=legacy(),current=project(id,book,old);
            if(changedEvents&&same(current.attempts,value.attempts))storage.setItem(eventKey,JSON.stringify(replaceAttempts(id,book,before.attempts)));
            if(changedMarker&&same(current.marker,value.marker))storage.setItem(markerKey,JSON.stringify(replaceMarker(id,old,before.marker)));
          }catch{}
        }
        try{refresh()}catch{}
        return false;
      }
    }
    return Object.freeze({read,write});
  }
  return Object.freeze({create});
});
