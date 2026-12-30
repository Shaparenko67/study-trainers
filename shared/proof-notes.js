(()=>{"use strict";const dialog=document.createElement('dialog');dialog.className='proof-note-dialog';dialog.setAttribute('aria-label','Пояснение к доказательству');dialog.innerHTML='<div class="proof-note-header"><div class="proof-note-title"></div><button type="button" class="proof-note-close">Закрыть</button></div><div class="proof-note-content"></div>';document.body.append(dialog);let previous;const stack=[];const closeButton=dialog.querySelector('.proof-note-close');closeButton.onclick=dismissTop;
let backdropPress=false;
const onBackdrop=e=>{
 if(e.target!==dialog)return false;
 const b=dialog.getBoundingClientRect();
 return e.clientX<b.left||e.clientX>=b.right||e.clientY<b.top||e.clientY>=b.bottom;
};
// Only simulate the wheel over the backdrop; let the browser scroll natively inside.
let wheelFrame=null,wheelGoal=0;
const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)');
function cancelBackdropWheel(){
 if(wheelFrame!==null)cancelAnimationFrame(wheelFrame);
 wheelFrame=null;
}
function stepBackdropWheel(){
 if(!dialog.open){wheelFrame=null;return;}
 const top=dialog.scrollTop,rest=wheelGoal-top;
 if(Math.abs(rest)<=2){dialog.scrollTop=wheelGoal;wheelFrame=null;return;}
 dialog.scrollTop=top+rest*.4;
 wheelFrame=requestAnimationFrame(stepBackdropWheel);
}
dialog.addEventListener('wheel',e=>{
 if(!dialog.open||e.ctrlKey||!onBackdrop(e)){cancelBackdropWheel();return;}
 e.preventDefault();
 const unit=e.deltaMode===1?16:e.deltaMode===2?dialog.clientHeight:1;
 const start=wheelFrame===null?dialog.scrollTop:wheelGoal;
 wheelGoal=Math.max(0,Math.min(dialog.scrollHeight-dialog.clientHeight,start+e.deltaY*unit));
 if(reduceMotion.matches){cancelBackdropWheel();dialog.scrollTop=wheelGoal;return;}
 if(wheelFrame===null)wheelFrame=requestAnimationFrame(stepBackdropWheel);
},{passive:false});
dialog.addEventListener('keydown',cancelBackdropWheel);
dialog.addEventListener('pointerdown',e=>{cancelBackdropWheel();backdropPress=e.button===0&&onBackdrop(e)});
dialog.addEventListener('pointercancel',()=>{backdropPress=false});
dialog.addEventListener('click',e=>{
 const dismiss=backdropPress&&e.button===0&&onBackdrop(e);
 backdropPress=false;
 if(dialog.open&&dismiss)dismissTop();
});
const title=dialog.querySelector('.proof-note-title'),target=dialog.querySelector('.proof-note-content');
function detachChildren(node){const fragment=document.createDocumentFragment();while(node.firstChild)fragment.append(node.firstChild);return fragment}
function dismissTop(){
 cancelBackdropWheel();backdropPress=false;
 const frame=stack.pop();
 if(!frame){dialog.close();return}
 title.replaceChildren(frame.title);target.replaceChildren(frame.content);dialog.scrollTop=frame.scroll;
 if(frame.opener?.isConnected)frame.opener.focus({preventScroll:true});else closeButton.focus({preventScroll:true});
}
// Native Escape must dismiss only the visible note. A subject explicitly closing
// the modal before navigating deliberately closes the entire note stack.
dialog.addEventListener('keydown',e=>{if(e.key==='Escape'&&!e.repeat){e.preventDefault();e.stopPropagation();dismissTop()}},true);
dialog.addEventListener('cancel',e=>{e.preventDefault();dismissTop()});
dialog.addEventListener('close',()=>{
 if(dialog.open)return;
 cancelBackdropWheel();backdropPress=false;stack.length=0;target.replaceChildren();title.replaceChildren();
 const opener=previous;previous=undefined;if(opener?.isConnected)opener.focus({preventScroll:true});
});
document.addEventListener('click',e=>{
 const b=e.target.closest('button[data-proof-note]');if(!b||e.defaultPrevented)return;
 const bank=b.closest('.proof-with-notes')?.querySelector('.proof-note-bank');
 const note=bank?.querySelector('[data-note="'+b.dataset.proofNote+'"]');if(!note)return;
 e.preventDefault();cancelBackdropWheel();
 // Copy the selected note before detaching its containing parent DOM.
 const html=note.innerHTML;
 if(dialog.open){const scroll=dialog.scrollTop;stack.push({title:detachChildren(title),content:detachChildren(target),scroll,opener:b})}else{previous=b;stack.length=0}
 target.innerHTML=html;title.replaceChildren();const heading=target.firstElementChild;if(heading?.tagName==='H4')title.append(heading);
 if(window.renderMathInElement){const opts={delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}],throwOnError:false};window.renderMathInElement(title,opts);window.renderMathInElement(target,opts)}
 if(!dialog.open)dialog.showModal();else closeButton.focus({preventScroll:true});dialog.scrollTop=0;
});})();
