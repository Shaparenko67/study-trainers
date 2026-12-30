/* Canonical self-assessment controls. Subjects retain grade semantics, persistence and undo. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerAssessment=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  const undoLabel='Отменить оценку';
  const labels=Object.freeze(['Повторить','С подсказкой или разбором','Самостоятельно']);
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  // Subject data-* actions retain their original semantics and values.
  function button(grade,{className='',attrs={},pressed,disabled=false}={}){
    if(!Number.isInteger(grade)||!labels[grade])throw TypeError('Unknown assessment grade');
    const data=Object.entries(attrs).map(([key,value])=>{
      if(!/^data-[\w-]+$/.test(key))throw TypeError('Invalid assessment data attribute');
      return ' '+key+'="'+escape(value)+'"';
    }).join('');
    return '<button type="button" class="trainer-assessment-button'+(className?' '+escape(className):'')+'"'+data+' data-assessment-grade="'+grade+'"'+(pressed===undefined?'':' aria-pressed="'+Boolean(pressed)+'"')+(disabled?' disabled':'')+'>'+labels[grade]+'</button>';
  }
  function buttons(options=()=>({}),grades=[0,1,2]){return grades.map(grade=>button(grade,options(grade))).join('')}
  function node(grade,options,doc=document){
    const t=doc.createElement('template');t.innerHTML=button(grade,options);return t.content.firstElementChild;
  }
  function setLabel(el,grade){if(!labels[grade])throw TypeError('Unknown assessment grade');el.textContent=labels[grade];el.dataset.assessmentGrade=String(grade)}
  return Object.freeze({labels,undoLabel,button,buttons,node,setLabel});
});
