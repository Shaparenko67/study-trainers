/* Canonical self-assessment controls. Subjects retain grade semantics, persistence and undo. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerAssessment=api;
})(typeof window==='object'?window:null,function(root){
  'use strict';
  const common=(typeof module==='object'&&module.exports?require('./labels.js'):root.TrainerLabels);
  const undoLabel=common.undoGrade;
  const GRADES=Object.freeze({REPEAT:0,HELP:1,INDEPENDENT:2});
  const labels=common.grades;
  function normalize(value){return typeof value==='number'&&Number.isInteger(value)&&value>=0&&value<=2?value:null}
  function label(value){const grade=normalize(value);return grade===null?'':labels[grade]}
  function canMarkIndependent({helpSeen=false,completedBeforeReveal=false}={}){return !helpSeen||completedBeforeReveal}
  // Explicit self-assessment can follow a comparison with the answer.
  // Exposure remains available for automated checks, but must never override a manual grade.
  function manualHints(grade,hints=0){return grade===GRADES.INDEPENDENT?0:hints}
  const escape=(typeof module==='object'&&module.exports?require('./escape.js'):root.TrainerEscape).html;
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
  function panel({heading=common.assessment,actionsHTML='',statusHTML='',actionsClass='',className='',attrs=''}={}){
    return '<div class="trainer-assessment-panel '+escape(className)+'"'+(attrs?' '+attrs:'')+'><b>'+escape(heading)+'</b><div class="trainer-assessment-actions '+escape(actionsClass)+'">'+actionsHTML+'</div>'+statusHTML+'</div>';
  }
  function node(grade,options,doc=document){
    const t=doc.createElement('template');t.innerHTML=button(grade,options);return t.content.firstElementChild;
  }
  function setLabel(el,grade){if(!labels[grade])throw TypeError('Unknown assessment grade');el.textContent=labels[grade];el.dataset.assessmentGrade=String(grade)}
  return Object.freeze({GRADES,labels,undoLabel,normalize,label,canMarkIndependent,manualHints,panel,button,buttons,node,setLabel});
});
