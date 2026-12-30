/* Shared clipboard for rendered course cards. LaTeX source is retained; EE may supply its own SVG/PNG formats. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerClipboard=api;
})(typeof window==='object'?window:null,function(root){
  'use strict';
  const labels=Object.freeze({condition:'Условие',answer:'Ответ',solution:'Разбор',statement:'Формулировка',proof:'Доказательство',scheme:'Схема'});
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const feedbackTimers=new WeakMap();
  const ignored='script,style,.equation-scroll,.equation-number,.katex-html,.proof-note-bank';
  const blocks='p,div,section,blockquote,h2,h3,h4,h5,h6,ul,ol';
  function button(kind,{title=labels[kind]||kind,attrs='',className=''}={}){
    return '<button type="button" class="theorem-copy trainer-clipboard-button '+esc(className)+'" title="Копировать" data-copy-title="'+esc(title)+'" aria-label="Копировать: '+esc(title)+'" aria-live="polite"'+(attrs?' '+attrs:'')+'>Копировать</button>';
  }
  function plainMath(node,notes){
    function read(n){
      if(!n)return '';
      if(n.nodeType===3)return n.nodeValue;
      if(n.nodeType!==1||n.matches(ignored))return '';
      if(n.matches('.katex-display,.katex')){
        const tex=n.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
        if(tex)return n.matches('.katex-display')?'\n$$\n'+tex+'\n$$\n':'$'+tex+'$';
      }
      if(n.matches('.equation-target')){
        const body=read(n.querySelector('.equation-expression')).trim();return '\n'+body+'\n('+n.dataset.equationTarget+')\n';
      }
      if(n.matches('.proof-footnote')){const id=n.dataset.proofNote;if(id&&notes)notes.add(id);return id?' ['+id+']':'';}
      if(n.matches('button:not(.equation-ref),[hidden]'))return '';
      if(n.matches('br'))return '\n';
      if(n.matches('pre'))return '\n```\n'+n.textContent+'\n```\n';
      const body=Array.from(n.childNodes,read).join('');
      if(n.matches('li')){const marker=n.parentElement.matches('ol')?(Array.from(n.parentElement.children).indexOf(n)+1)+'. ':'- ';return '\n'+marker+body.trim()+'\n'}
      return n.matches(blocks)?'\n'+body.trim()+'\n':body;
    }
    return read(node);
  }
  function section(button){
    const owner=button.closest('[data-copy-section],details');
    if(!owner)throw Error('No copy section');
    return [owner,[...owner.childNodes].filter(n=>n.nodeType===3||n.nodeType===1&&n.tagName!=='SUMMARY'&&!n.hasAttribute('data-copy-heading'))];
  }
  function sectionText(button){
    const [owner,nodes]=section(button),notes=new Set();
    const body=nodes.map(n=>plainMath(n,notes)).join('\n');
    const bank=owner.querySelector('.proof-note-bank');
    const footnotes=bank?[...bank.children].filter(n=>notes.has(n.dataset.note)).map(n=>'['+n.dataset.note+'] '+plainMath(n).trim()):[];
    return [button.dataset.copyTitle||'',body,footnotes.join('\n\n')].filter(s=>s.trim()).map(s=>s.trim()).join('\n\n').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n');
  }
  function sectionHtml(button){
    const [owner,nodes]=section(button),doc=owner.ownerDocument,out=doc.createElement('div'),heading=doc.createElement('h3');
    heading.textContent=button.dataset.copyTitle||'';out.append(heading);
    const notes=new Set();nodes.forEach(n=>plainMath(n,notes));
    function clone(node){
      const copy=node.cloneNode(true);if(copy.nodeType!==1)return copy;
      // Replace rendered KaTeX with original source, not a duplicated MathML/HTML tree.
      const math=[...(copy.matches?.('.katex-display,.katex')?[copy]:[]),...copy.querySelectorAll('.katex-display,.katex')];
      for(const m of math){
        if(!m.parentNode&&m!==copy)continue;
        if(m.closest('.katex-display')&&m!==m.closest('.katex-display'))continue;
        const tex=m.querySelector('annotation[encoding="application/x-tex"]')?.textContent;
        if(!tex)continue;
        const replacement=doc.createElement(m.matches('.katex-display')?'div':'span');
        replacement.textContent=m.matches('.katex-display')?'$$\n'+tex+'\n$$':'$'+tex+'$';
        if(m===copy)return replacement;
        m.replaceWith(replacement);
      }
      for(const foot of copy.querySelectorAll('.proof-footnote')){const text=doc.createTextNode(foot.dataset.proofNote?' ['+foot.dataset.proofNote+']':'');foot.replaceWith(text)}
      for(const n of copy.querySelectorAll(ignored+',button,[hidden],iframe,object,embed,form,input,textarea,select,link,meta'))n.remove();
      for(const n of [copy,...copy.querySelectorAll('*')]){
        for(const a of [...n.attributes]){
          // Keep semantic table/list structure and ordinary vetted URLs, strip scripts/events/UI state.
          if(/^on/i.test(a.name)||a.name==='id'||a.name==='class'||a.name==='style'||a.name.startsWith('data-')||a.name.startsWith('aria-')||
            ((a.name==='href'||a.name==='src')&&/^\s*(?:javascript|vbscript|data):/i.test(a.value)))n.removeAttribute(a.name);
        }
      }
      return copy;
    }
    for(const n of nodes){if(n.nodeType!==1||!n.matches(ignored+',button,[hidden],iframe,object,embed,form,input,textarea,select,link,meta'))out.append(clone(n));}
    const bank=owner.querySelector('.proof-note-bank');if(bank&&notes.size){const h=doc.createElement('h4');h.textContent='Примечания';out.append(h);for(const n of bank.children)if(notes.has(n.dataset.note)){const p=doc.createElement('div');p.textContent='['+n.dataset.note+'] ';p.append(clone(n));out.append(p)}}
    return out.innerHTML;
  }
  async function write(payload){
    const data=typeof payload==='string'?{text:payload}:payload||{},navigator=root?.navigator,doc=root?.document;
    if(navigator?.clipboard?.write&&root.ClipboardItem){
      try{
        const blob=(value,type)=>typeof value?.then==='function'?value: value instanceof Blob?value:new Blob([value],{type});
        const formats=data.items||[{...(data.text!==undefined?{'text/plain':blob(data.text,'text/plain')}:{}),...(data.html!==undefined?{'text/html':blob(data.html,'text/html')}: {})}];
        const items=Array.isArray(formats)?formats:[formats];
        if(items.length&&(items[0] instanceof root.ClipboardItem||Object.keys(items[0]).length)){await navigator.clipboard.write(items.map(x=>x instanceof root.ClipboardItem?x:new root.ClipboardItem(x)));return 'rich'}
      }catch{if(data.text===undefined)throw Error('Clipboard format unavailable')}
    }
    if(data.text===undefined)throw Error('Clipboard unavailable');
    if(navigator?.clipboard?.writeText){try{await navigator.clipboard.writeText(data.text);return 'text'}catch{}}
    if(!doc)throw Error('Clipboard unavailable');
    const last=doc.activeElement,sel=root.getSelection(),ranges=Array.from({length:sel?.rangeCount??0},(_,i)=>sel.getRangeAt(i).cloneRange());
    const field=doc.createElement('textarea');field.value=data.text;field.readOnly=true;field.style.cssText='position:fixed;top:0;left:0;opacity:0;pointer-events:none';doc.body.append(field);
    try{field.select();field.setSelectionRange(0,data.text.length);if(!doc.execCommand('copy'))throw Error('Clipboard unavailable')}
    finally{field.remove();last?.focus({preventScroll:true});if(sel&&ranges.length){sel.removeAllRanges();for(const range of ranges)sel.addRange(range)}}
    return 'text';
  }
  function feedback(btn,success=true){
    clearTimeout(feedbackTimers.get(btn));
    btn.dataset.copyState=success?'ok':'error';
    if(btn.classList.contains('theorem-copy'))btn.textContent=success?'Скопировано':'Не скопировано';
    feedbackTimers.set(btn,setTimeout(()=>{delete btn.dataset.copyState;if(btn.classList.contains('theorem-copy'))btn.textContent='Копировать'},1800));
  }
  async function copy(btn){
    try{await write({text:sectionText(btn),html:sectionHtml(btn)});btn.dispatchEvent(new root.CustomEvent('trainer-copy',{bubbles:true,detail:{title:btn.dataset.copyTitle}}));feedback(btn,true);return true}
    catch{feedback(btn,false);return false}
  }
  function bind(doc=root?.document){
    if(!doc||doc.documentElement.dataset.trainerClipboardBound)return;
    doc.documentElement.dataset.trainerClipboardBound='true';
    doc.addEventListener('click',e=>{const btn=e.target.closest?.('.theorem-copy');if(!btn)return;e.preventDefault();e.stopPropagation();copy(btn)},true);
  }
  if(root?.document)bind();
  return Object.freeze({labels,button,plainMath,sectionText,sectionHtml,write,feedback,copy,bind});
});
