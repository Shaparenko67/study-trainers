/* Per-tab view only. Never sync grades, answers, or scroll state between devices. */
(() => {
  const key = 'trainer-reload-view-v1:' + location.pathname.replace(/(?:index\.html)?\/?$/, '/');
  const summary = el => el.querySelector(':scope > summary')?.firstChild?.textContent?.trim() || '';
  const usable = el => !el.closest('[hidden],dialog,[role="dialog"]');
  let saved;
  try {
    if (performance.getEntriesByType('navigation')[0]?.type === 'reload') {
      saved = JSON.parse(sessionStorage.getItem(key));
      if (Number.isFinite(saved?.y)) history.scrollRestoration = 'manual';
      else saved = null;
    }
  } catch { saved = null; }

  // Scope repeated labels (e.g. "Формулировка") to their panel, not the whole page.
  function signature(el) {
    return el.id ? '#' + el.id :
      el.tagName + ':' + (el.closest('[id]')?.id || '') + ':' +
      (el.tagName === 'DETAILS' ? summary(el) : el.textContent.trim()).slice(0, 100);
  }
  function indexed(selector) {
    const seen = new Map(), result = new Map();
    for (const el of document.querySelectorAll(selector)) {
      if (!usable(el)) continue;
      const id = signature(el), n = seen.get(id) || 0;
      seen.set(id, n + 1);
      result.set(id + ':' + n, el);
    }
    return result;
  }
  const headings = 'summary,h2,h3,h4';
  function mount({ capture, restore } = {}) {
    window.TrainerView.ready = true;
    function snapshot() {
      const entries = indexed('details');
      let anchor = null, distance = Infinity;
      const y = window.scrollY, height = window.innerHeight;
      if (y > 5) for (const [id, el] of indexed(headings)) {
        if (!el.getClientRects().length) continue;
        const { top } = el.getBoundingClientRect();
        if (top < -height / 2 || top > height * .8 || Math.abs(top) >= distance) continue;
        anchor = { id, top };
        distance = Math.abs(top);
      }
      try {
        sessionStorage.setItem(key, JSON.stringify({
          y, anchor, panel: [...entries].map(([id, el]) => [id, el.open]),
          extra: capture?.()
        }));
      } catch { /* Reload still works with storage disabled. */ }
    }
    if (saved) {
      if (saved.extra) restore?.(saved.extra);
      const state = new Map(Array.isArray(saved.panel) ? saved.panel : []);
      for (const [id, el] of indexed('details')) {
        if (state.has(id)) el.open = state.get(id) === true;
      }
      requestAnimationFrame(() => {
        const node = saved.anchor && indexed(headings).get(saved.anchor.id);
        const y = node?.getClientRects().length && Number.isFinite(saved.anchor.top)
          ? window.scrollY + node.getBoundingClientRect().top - saved.anchor.top : saved.y;
        window.scrollTo({ top: Math.max(0, y), behavior: 'instant' });
      });
    }
    window.addEventListener('pagehide', snapshot);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') snapshot();
    });
  }
  window.TrainerView = { mount };
})();

// Native editing is the primary entry point; the web editor stays available as a fallback.
(() => {
 const subject=location.pathname.match(/^\/study-trainers\/session\/(matan|diffeq|mots|electrical|java|scilab|glossary)\//)?.[1];
 if(!subject)return;
 function mountEditor(){
  const panel=document.querySelector('.trainer-session');
  if(!panel||panel.querySelector('[data-edit-card]'))return;
  const protocol='study-cards://'+subject+'/';
  const web='../shared/editor.html?subject='+subject;
  function link(label,href,external=false){
   const el=document.createElement('a');
   el.textContent=label;el.href=href;el.dataset.editCard='';
   if(external){el.target='_blank';el.rel='noopener noreferrer'}
   return el;
  }
  panel.append(' · ',link('Редактор',protocol+'pick/0'),' · ',link('Веб-редактор',web,true));
  const selector={matan:'#thcard,#pcard',diffeq:'.prob,#broadCard',mots:'#content article',electrical:'#task',scilab:'#thcard,#tkcard',java:'#practice article,#qPrompt',glossary:'article.card'}[subject];
  function attach(){
   for(const node of document.querySelectorAll(selector)){
    const card=node.id==='qPrompt'?node.closest('article'):node;
    if(!card||card.querySelector('[data-edit-card]')||!card.children.length)continue;
    const a=link('✎ Редактировать',protocol+'pick/0');
    a.style.cssText='display:block;width:fit-content;margin:0 0 8px auto;font-size:14px;color:var(--soft);grid-column:1/-1';
    const setTarget=()=>{
     const heading=card.querySelector('.tag,.ph h3,.meta,h3,h2,.t,#qPrompt')?.textContent.trim()||'';
     let id='';
     if(subject==='matan')id=card.querySelector('.tag')?.textContent.split(' ')[0].replace(/^[ДФ]/,'№');
     if(subject==='diffeq'||subject==='scilab')id=heading.match(/^(?:Задача )?([A-ZА-Я]\d+)/)?.[1].replace(/^Q/,'СДО ');
     if(subject==='mots')id=heading.match(/(?:^|· )([ТДЗ№]\d+)/)?.[1].replace('№','З');
     const title=card.querySelector('#qPrompt,#question,.t,h3,h2')?.textContent.trim()||heading;
     a.href=id?protocol+encodeURIComponent(id)+'/1':title?protocol+'title/'+encodeURIComponent(title.slice(0,110)):protocol+'pick/0';
    };
    setTarget();a.addEventListener('click',setTarget);a.addEventListener('contextmenu',setTarget);
    card.prepend(a);
   }
  }
  let pending=false;
  new MutationObserver(records=>{
   if(pending||!records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&!n.hasAttribute('data-edit-card'))))return;
   pending=true;requestAnimationFrame(()=>{pending=false;attach()});
  }).observe(document.body,{childList:true,subtree:true});
  attach();
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',mountEditor,{once:true});else mountEditor();
})();
