/* Configurable trainer navigation and common variant header. Storage/subject actions remain adapters. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerShell=api;
})(typeof window==='object'?window:null,function(root){
  'use strict';
  const labels=Object.freeze({
    theory:'Теория',practice:'Задачи',variants:'Варианты',review:'Повторение',progress:'Прогресс',
    reference:'Шпаргалка',sources:'Источники',examples:'Разбор задач'
  });
  const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const get=(value,doc=root?.document)=>typeof value==='string'?doc?.querySelector(value):value;
  const label=tab=>tab.label||labels[tab.role]||tab.role;
  // New trainers can render their tabs directly; existing trainers may enhance their original DOM.
  function tabs(config){
    return config.map((tab,i)=>'<button type="button" class="trainer-shell-tab" data-trainer-tab="'+escape(tab.role)+'"'+(tab.id?' id="'+escape(tab.id)+'"':'')+(tab.panel?' aria-controls="'+escape(tab.panel)+'"':'')+' role="tab" aria-selected="'+Boolean(tab.selected??i===0)+'"'+(tab.attrs?' '+tab.attrs:'')+'>'+escape(label(tab))+(tab.description?'<small>'+escape(tab.description)+'</small>':'')+'</button>').join('');
  }
  function mount({nav,tabs:config=[],pickerToggle,hasPicker=()=>true,onSelect}={}){
    const container=get(nav);if(!container)return null;
    container.classList.add('trainer-shell-tabs');
    const buttons=config.map(spec=>{
      const button=get(spec.selector||('#'+spec.id),container.ownerDocument);if(!button||!container.contains(button))return null;
      button.dataset.trainerTab=spec.role;button.classList.add('trainer-shell-tab');
      const text=[...button.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());
      if(text)text.textContent=label(spec);else button.insertBefore(container.ownerDocument.createTextNode(label(spec)),button.firstChild);
      if(onSelect)button.addEventListener('click',()=>onSelect(spec.role,spec,button));
      return [button,spec];
    }).filter(Boolean);
    const toggle=get(pickerToggle,container.ownerDocument);
    const update=()=>{
      const active=buttons.find(([b])=>b.getAttribute('aria-selected')==='true'||b.getAttribute('aria-pressed')==='true'||b.classList.contains('active'));
      if(toggle&&active){const role=active[1].role,visible=typeof hasPicker==='function'?hasPicker(role,active[1]):hasPicker.includes(role);toggle.hidden=!visible;
        // The entire toolbar may also be empty off picker tabs.
        const bar=toggle.closest('.trainer-overview-bar');if(bar&&bar.querySelectorAll('button,a,input,select').length===1)bar.hidden=!visible;
      }
    };
    const observer=root?.MutationObserver?new root.MutationObserver(update):null;
    observer?.observe(container,{subtree:true,attributes:true,attributeFilter:['aria-selected','aria-pressed','class']});update();
    return {update,disconnect:()=>observer?.disconnect()};
  }
  const defaults=Object.freeze({
    random:'newticket',codeForm:'ticket-code-form',codeInput:'ticket-code',codeButton:'ticket-code-submit',codeSummary:'ticket-code-summary',codeDisclosure:'ticket-code-disclosure',codeError:'ticket-code-error',codeHelp:'ticket-code-help',
    historySummary:'ticket-history-summary',historyCounter:'ticket-history-count',historyHost:'ticket-history-list',historyDisclosure:'ticket-history',
    close:'ticket-close',complete:'ticket-finish',repeat:'ticket-repeat',status:'ticket-progress',current:null,empty:'ticket-empty',storageError:'ticket-storage-error'
  });
  const id=(ids,k)=>ids[k]?' id="'+escape(ids[k])+'"':'';
  function variantHeader({ids:overrides={},settingsHTML='',extraHTML='',codeHelp='',codePlaceholder='Код варианта',randomLabel='Новый вариант'}={}){
    const ids={...defaults,...overrides};
    return '<div class="trainer-variant-header">'+
      '<div class="trainer-variant-settings">'+settingsHTML+'<button type="button" class="btn primary"'+id(ids,'random')+'>'+escape(randomLabel)+'</button></div>'+
      '<details class="ticket-code-disclosure trainer-variant-disclosure"'+id(ids,'codeDisclosure')+'><summary'+id(ids,'codeSummary')+'>Код варианта</summary><form class="trainer-variant-code-form controls"'+id(ids,'codeForm')+'><input type="text"'+id(ids,'codeInput')+' placeholder="'+escape(codePlaceholder)+'" aria-label="Код варианта" autocomplete="off" spellcheck="false" maxlength="512"'+((codeHelp&&ids.codeHelp)||ids.codeError?' aria-describedby="'+escape([codeHelp&&ids.codeHelp,ids.codeError].filter(Boolean).join(' '))+'"':'')+'><button type="submit" class="btn"'+id(ids,'codeButton')+'>Открыть вариант</button></form>'+
      (codeHelp?'<p class="meta trainer-variant-help"'+id(ids,'codeHelp')+'>'+codeHelp+'</p>':'')+(ids.codeError?'<p role="alert" hidden'+id(ids,'codeError')+'></p>':'')+'</details>'+
      '<details class="ticket-history trainer-variant-disclosure"'+id(ids,'historyDisclosure')+'><summary'+id(ids,'historySummary')+'>История вариантов <span class="ticket-history-count"'+id(ids,'historyCounter')+'>(0)</span></summary><div'+id(ids,'historyHost')+'></div></details>'+
      (ids.storageError?'<p role="alert" hidden'+id(ids,'storageError')+'></p>':'')+
      '<div class="trainer-variant-current ticket-current"'+id(ids,'current')+'>'+
      (ids.status?'<div class="trainer-variant-status" aria-live="polite" hidden'+id(ids,'status')+'></div>':'')+
      '<div class="trainer-variant-actions controls">'+extraHTML+
      (ids.close?'<button type="button" class="btn" hidden'+id(ids,'close')+'>Закрыть вариант</button>':'')+
      (ids.complete?'<button type="button" class="btn primary" hidden disabled'+id(ids,'complete')+'>Завершить вариант</button>':'')+
      (ids.repeat?'<button type="button" class="btn" hidden'+id(ids,'repeat')+'>Повторить вариант</button>':'')+
      '</div></div>'+(ids.empty?'<p class="trainer-variant-empty" hidden'+id(ids,'empty')+'>Нет открытого варианта.</p>':'')+'</div>';
  }
  function mountVariants(host,config={},controls={}){
    const target=get(host);if(!target)return null;
    target.innerHTML=variantHeader(config);
    const ids={...defaults,...config.ids};return root.TrainerVariants.mountControls({...ids,...controls,bottomComplete:null});
  }
  return Object.freeze({labels,tabs,mount,variantHeader,mountVariants,variantIds:defaults});
});
