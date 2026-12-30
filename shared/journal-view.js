/* Journal presentation and input wiring, store and dictation are injected. */
(function(root,factory){
 const api=factory(root);
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.TrainerJournalView=api;
})(typeof window==='object'?window:null,function(root){
"use strict";
const esc=(typeof module==='object'&&module.exports?require('./escape.js'):root.TrainerEscape).html;
const storeAPI=typeof module==='object'&&module.exports?require('./journal-store.js'):root.TrainerJournalStore;
const voiceAPI=typeof module==='object'&&module.exports?require('./voice.js'):root.TrainerVoice;
function buttons(mode,scope){
 if(mode==="scoped")return {voice:'data-voice="note"',save:'data-note-save="'+esc(scope)+'"',close:k=>'data-note-close="'+esc(k)+'"',del:k=>'data-note-delete="'+esc(k)+'"'};
 return {voice:'data-act="voice-note"',save:'data-act="note-save"',close:k=>'data-act="note-close" data-key="'+esc(k)+'"',del:k=>'data-act="note-delete" data-key="'+esc(k)+'"'};
}
function journalEntries(entries,{mode="common",scope=""}={}){
 const a=buttons(mode,scope);
 return entries.map(n=>'<div class="trainer-entry u-entry entry"><small>'+esc(new Date(n.time).toLocaleDateString("ru-RU"))+' · '+(n.closed?"исправлена":"открыта")+'</small><p class="study-text">'+esc(n.text)+'</p><div class="trainer-actions controls">'+(!n.closed?'<button type="button" class="btn u-btn" '+a.close(n.key)+'>Исправил без подсказки</button>':'')+'<button type="button" class="btn u-btn" '+a.del(n.key)+'>Удалить</button></div></div>').join("")||'<p class="mode">Пока нет записей.</p>';
}
function journalMarkup(entries,{mode="common",scope="",draft="",status=""}={}){
 const a=buttons(mode,scope),cls=mode==="scoped"?"study":mode==="enhanced"?"u-notes enhance":"";
 return '<section class="trainer-journal '+cls+'"><h4>Журнал ошибок · '+entries.filter(n=>!n.closed).length+' открытых</h4><label>Что именно не получилось?<textarea class="u-note-input" '+(mode==="scoped"?'data-note-draft="'+esc(scope)+'"':'')+' placeholder="Например: выбрал неверный метод, перепутал знак.">'+esc(draft)+'</textarea></label><div class="trainer-actions u-row controls"><button type="button" class="btn u-btn" '+a.save+'>Сохранить ошибку</button><small class="voice-status u-voice-status" role="status">'+esc(status)+'</small></div><div class="u-note-list">'+journalEntries(entries,{mode,scope})+'</div></section>';
}
const unsaved=new Map(); // scope → text the storage refused; it stays in the field when the journal is drawn again
function mountJournal(host,scope,{store=storeAPI.create(),dictate=voiceAPI?.dictate}={}){
 if(!host)return;host.querySelector(".trainer-journal")?.remove();if(!scope)return;
 let state;try{state=store.read()}catch{const p=document.createElement("p");p.className="trainer-journal";p.textContent="Журнал недоступен: проверьте локальное хранилище.";host.append(p);return}
 const list=s=>store.list(s,scope);
 host.insertAdjacentHTML("beforeend",journalMarkup(list(state),{draft:unsaved.get(scope)??state.drafts[scope]??""}));
 const el=host.lastElementChild,t=el.querySelector("textarea"),status=el.querySelector(".voice-status");
 function edit(fn){try{return fn()}catch{status.textContent="Не удалось сохранить в браузере.";return null}}
 const saveDraft=()=>{unsaved.set(scope,t.value);edit(()=>{store.draft(scope,t.value);unsaved.delete(scope)})};
 if(unsaved.has(scope))saveDraft();
 t.addEventListener("input",saveDraft);
 el.addEventListener("click",e=>{const b=e.target.closest("[data-act]");if(!b)return;const act=b.dataset.act;
 if(act==="voice-note"){dictate?.(t,b,status);return}
 if(act==="note-save"){const value=t.value.trim();if(!value)return;state=edit(()=>store.add(scope,value));if(state){unsaved.delete(scope);t.value=""}}
 else if(act==="note-close"||act==="note-delete"){if(!confirm(act==="note-close"?"Самостоятельно исправил ошибку?":"Удалить запись?"))return;state=edit(()=>store.mark(scope,b.dataset.key,act==="note-close"))}
 else return;
 if(state){const entries=list(state);el.querySelector(".u-note-list").innerHTML=journalEntries(entries);el.querySelector("h4").textContent="Журнал ошибок · "+entries.filter(n=>!n.closed).length+" открытых";status.textContent="Сохранено в браузере."}
 });
}
return Object.freeze({journalMarkup,journalEntries,mountJournal});
});
