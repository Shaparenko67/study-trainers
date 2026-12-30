/* Per-tab view only. Never sync grades, answers, or scroll state between devices. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerView=api;
})(typeof window==='object'?window:null,function(root){
  "use strict";
  if(!root?.document)return {};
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
  return { mount };
});
