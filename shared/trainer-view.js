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
  function mount({ capture, restore, route, force, preferInitial = false, acceptSaved } = {}) {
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
      return { y, anchor, panel: [...entries].map(([id, el]) => [id, el.open]), extra: capture?.() };
    }
    function restoreView(view) {
      if (!view) return;
      if (view.extra) restore?.(view.extra);
      const state = new Map(Array.isArray(view.panel) ? view.panel : []);
      for (const [id, el] of indexed('details')) {
        if (state.has(id)) el.open = state.get(id) === true;
      }
      requestAnimationFrame(() => {
        const node = view.anchor && indexed(headings).get(view.anchor.id);
        const y = node?.getClientRects().length && Number.isFinite(view.anchor.top)
          ? window.scrollY + node.getBoundingClientRect().top - view.anchor.top : view.y;
        window.scrollTo({ top: Math.max(0, y || 0), behavior: 'instant' });
      });
    }
    const navKey = 'trainerViewV2';
    const own = state => state?.[navKey]?.key === key ? state[navKey] : null;
    const initial = own(history.state);
    const savedCandidate = saved && (!acceptSaved || acceptSaved(saved.extra)) ? saved : null;
    if (!preferInitial && (savedCandidate || initial?.view)) restoreView(savedCandidate || initial.view);
    // Browser-native, same-document navigation; only semantic route changes create entries.
    // The in-memory copy saves the leaving view on Back/Forward, including scroll position.
    let entry = initial?.id || crypto.randomUUID?.() || String(Date.now());
    let pending = null, restoring = false, scrollTimer = null;
    const remembered = new Map();
    const identity = view => JSON.stringify(route?.(view.extra));
    const setEntry = (view, push = false) => {
      if (!route) return;
      remembered.set(entry, view);
      try {
        history[push ? 'pushState' : 'replaceState'](
          {...history.state, [navKey]: {key, id: entry, view}}, '');
      } catch { /* Navigation still works without writable history. */ }
    };
    function settle() {
      if (!pending) return;
      const {before, forced, timer} = pending;
      clearTimeout(timer);
      pending = null;
      const after = snapshot();
      if (identity(before) !== identity(after) || forced) {
        entry = crypto.randomUUID?.() || String(Date.now()) + Math.random();
        setEntry(after, true);
      } else setEntry(after);
    }
    function begin(event) {
      if (restoring || !route || event.defaultPrevented) return;
      if (event.type === 'keydown' && (event.altKey || event.ctrlKey || event.metaKey ||
          !['Enter',' ','ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))) return;
      if (event.type === 'click' && !event.target.closest('button,a,summary,select,[role="tab"]')) return;
      settle();
      const before = snapshot();
      setEntry(before);
      const forced = event.type === 'click' && Boolean(force?.(event.target));
      pending = { before, forced, timer: setTimeout(settle, 0) };
    }
    if (route) {
      history.scrollRestoration = 'manual';
      setEntry(snapshot());
      for (const event of ['click','keydown','change']) document.addEventListener(event, begin, true);
      window.addEventListener('popstate', event => {
        const target = own(event.state);
        if (!target || target.id === entry) return;
        if (pending) {clearTimeout(pending.timer);pending = null;}
        clearTimeout(scrollTimer);
        remembered.set(entry, snapshot());
        entry = target.id;
        restoring = true;
        try {
          restoreView(remembered.get(entry) || target.view);
        } finally {
          requestAnimationFrame(() => { restoring = false; setEntry(snapshot()); });
        }
      });
      window.addEventListener('scroll', () => {
        if (restoring || pending) return;
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(() => {
          if (!restoring && !pending && own(history.state)?.id === entry) setEntry(snapshot());
        }, 120);
      }, {passive:true});
    }
    function save() {
      const view = snapshot();
      if (route && own(history.state)?.id === entry) setEntry(view);
      try { sessionStorage.setItem(key, JSON.stringify(view)); } catch {}
    }
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') save();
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
