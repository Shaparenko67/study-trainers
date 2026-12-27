
(() => {
"use strict";
const $=id=>document.getElementById(id);
const CONFIG="trainers-cloud-config-v1", SESSION="trainers-cloud-session-v1";
const GOOGLE_CALLBACK = "google_callback"; // Both account routes are explicitly allowlisted in Supabase.
const PROVIDER = "trainers-cloud-provider-v1", LINK_USER = "trainers-cloud-link-user-v1", EDITOR_LOGIN = "study-editor:github-login";
const PROVIDER_NAMES = { google: "Google", github: "GitHub", link: "GitHub" };
const { config: googleConfig, labels, cleanSnapshot, snapshot, apply, merge, synchronize, loadGoogleAuth } = window.TrainerSync;
const googleEnabled = Boolean(googleConfig.url && googleConfig.key);
let googleAuth;

const read = (store, key, fallback) => {
 try { return JSON.parse(store.getItem(key)) ?? fallback; } catch { return fallback; }
};
function download(data,name){const a=document.createElement("a"),url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:"application/json"}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000)}
const saved=read(localStorage,CONFIG,read(localStorage,"du-cloud-config-v1",{}));
$("url").value=saved.url||"";$("key").value=saved.key||"";
let session = googleEnabled ? null : read(sessionStorage, SESSION, null);
let busy = false;
let githubEnabled = null; // null: availability could not be verified
let editorEligible = false;
let editorGrantReady = false;
const editorAuth = window.StudyEditorAuth;
const inDraftAccount = location.pathname.startsWith("/study-trainers/session/account/");
if ($("google")) $("google").hidden = !googleEnabled;
$("legacy").hidden = googleEnabled;
const status=t=>$("status").textContent=t;
function cfg(){
 const settings = googleEnabled ? googleConfig : { url: $("url").value, key: $("key").value };
 const url = settings.url.trim().replace(/\/$/, "");
 const key = settings.key.trim();
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(url))throw Error("Укажите URL проекта Supabase.");
 if(!key)throw Error("Укажите публичный ключ проекта.");
 if(!key.startsWith("sb_publishable_")){try{const role=JSON.parse(atob(key.split(".")[1].replace(/-/g,"+").replace(/_/g,"/"))).role;if(role!=="anon")throw Error()}catch{throw Error("Допустим только публичный publishable или anon key.")}}
 return {url,key};
}
function active(){try{const c=cfg();return session?.access_token&&session?.project===c.url&&session?.user?.id}catch{return false}}
function render(){
 $("identity").textContent=active()?"Вы вошли: "+(session.user.email||"аккаунт Supabase"):"Вы не вошли. Локальный режим доступен.";
 $("sync").disabled=busy||!active();$("logout").disabled=busy||!active();$("login").disabled=busy;$("signup").disabled=busy;
 if ($("google")) {
   $("google").hidden = !googleEnabled || Boolean(active());
   $("google").disabled = busy || !googleAuth;
 }
 const signedIn = Boolean(active());
 const linked = signedIn && Boolean(githubIdentity());
 const editorVisible = signedIn && editorEligible && inDraftAccount;
 $("editor-link").hidden = !editorVisible;
 $("editor-authorize").hidden = !editorVisible || editorGrantReady;
 $("editor-authorize").disabled = busy;
 $("editor-status").hidden = !editorVisible;
 $("github").hidden = githubEnabled !== true || signedIn;
 $("github").disabled = busy || !googleAuth;
 // Linking an existing session is safe to offer even when provider discovery failed.
 // Supabase still enforces the provider and manual-linking settings.
 $("link-github").hidden = !googleEnabled || !signedIn || linked;
 $("link-github").disabled = busy || !googleAuth;
 $("github-hint").hidden = !googleEnabled || (!signedIn && githubEnabled !== true);
 $("github-hint").textContent = linked
   ? "GitHub привязан. Прогресс общий при входе через Google и GitHub."
   : signedIn
     ? "Привяжите GitHub, чтобы входить любым из двух способов с одним и тем же прогрессом." + (githubEnabled === true ? "" : githubEnabled === false ? " Сервер пока не подтвердил доступность GitHub; результат привязки проверит Supabase." : " Не удалось проверить доступность GitHub; результат привязки проверит Supabase.")
     : "Уже занимались через Google? Сначала войдите через Google и привяжите GitHub. Иначе вход через GitHub может создать отдельный аккаунт без вашего прогресса.";
 $("summary").textContent="Локальные данные: "+Object.keys(snapshot()).map(k=>labels[k]||"Черновик ДУ").filter((v,i,a)=>a.indexOf(v)===i).join(" · ");
}
async function request(path,opt={},token){const c=cfg();const res=await fetch(c.url+path,{...opt,headers:{apikey:c.key,"Content-Type":"application/json",...(token?{Authorization:"Bearer "+token}:{}),...(opt.headers||{})}});const raw=await res.text();let j;try{j=JSON.parse(raw)}catch{j=raw}if(!res.ok)throw Error(j?.msg||j?.message||j?.error_description||("HTTP "+res.status));return j}
function keep(r,c){if(!r?.access_token||!r?.user?.id)throw Error("Сервер не вернул сессию.");session={...r,project:c.url,expires_at:r.expires_at||Math.floor(Date.now()/1000)+(r.expires_in||3600)};if (!googleEnabled) sessionStorage.setItem(SESSION,JSON.stringify(session));}
function githubIdentity() {
 return session?.user?.identities?.find(identity => identity.provider === "github");
}

// A verified identity controls only the convenience link and auto-start hint.
// It cannot authorize the editor or supply a GitHub write token.
async function rememberEditorLogin(provider) {
 editorEligible = false;
 const uid = session?.user?.id;
 if (!uid) { localStorage.removeItem(EDITOR_LOGIN); return; }
 try {
   const { data, error } = await googleAuth.getUser();
   if (error || data?.user?.id !== uid || session?.user?.id !== uid) throw Error("Сессия не подтверждена.");
   const identity = data.user.identities?.find(item => item.provider === "github");
   const login = identity?.identity_data?.user_name || identity?.identity_data?.preferred_username;
   editorEligible = typeof login === "string" && login.toLowerCase() === "shafed";
   const previous = read(localStorage, EDITOR_LOGIN, null);
   // Google sign-in does not auto-open GitHub just because the accounts are linked.
   const wasGithub = previous?.provider === "github" && previous?.login === "shafed" && previous?.uid === uid;
   if (editorEligible && (provider === "github" || (!provider && wasGithub))) {
     localStorage.setItem(EDITOR_LOGIN, JSON.stringify({ provider: "github", login: "shafed", uid }));
   } else localStorage.removeItem(EDITOR_LOGIN);
 } catch { localStorage.removeItem(EDITOR_LOGIN); }
}


// This is the existing repository-only GitHub App, prepared at the account step.
// No new scope. GitHub validates the bearer; the UID-bound hint only schedules OAuth.
async function prepareEditorGrant(manual=false, returningFromEditor=false) {
 if (!inDraftAccount || !editorEligible || !active() || !editorAuth) return;
 editorGrantReady = false;
 const existing = editorAuth.readEditorSession();
 if (existing) {
   try {
     const response = await fetch("https://api.github.com/user", { cache: "no-store", credentials: "omit", redirect: "error", headers: { Authorization: "Bearer " + existing, Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(6000) });
     if (response.status === 401 || response.status === 403) editorAuth.clearEditorSession();
     else {
       if (!response.ok) throw Error("GitHub временно недоступен.");
       const user = await response.json();
       if (typeof user.login !== "string" || user.login.toLowerCase() !== "shafed") {
         editorAuth.clearEditorSession(); editorAuth.blockAuto();
         $("editor-status").textContent = "Доступ к редактору не подтверждён: разрешено только shafed.";
         return;
       }
       editorGrantReady = true;
       $("editor-status").textContent = "Доступ к редактору готов в этой вкладке.";
       sessionStorage.removeItem(editorAuth.autoKey);
       return;
     }
   } catch {
     $("editor-status").textContent = "Не удалось проверить доступ к редактору. Попробуйте синхронизацию снова.";
     return;
   }
 }
 // The return page never starts another flow, even after an error or cancellation.
 if (returningFromEditor || (!manual && !editorAuth.canAutoEnter(session.user.id))) {
   $("editor-status").textContent = "Для редактирования подготовьте доступ GitHub в этой вкладке.";
   return;
 }
 $("editor-status").textContent = "Подготавливаем доступ к редактору через GitHub…";
 await editorAuth.begin({ returnToAccount: true, manual });
}

// Distinguish an unavailable discovery request from a confirmed provider state.
async function readProviders() {
 try {
   const value = (await request("/auth/v1/settings", { signal: AbortSignal.timeout(6000) })).external?.github;
   githubEnabled = typeof value === "boolean" ? value : null;
 } catch { githubEnabled = null; }
}

async function startOAuth(action) {
 const callback = new URL(location.pathname.replace(/\/index\.html$/, "/"), location.origin);
 callback.searchParams.set(GOOGLE_CALLBACK, "1");
 if (action === "link") {
   if (!active()) throw Error("Сначала войдите через Google.");
   sessionStorage.setItem(LINK_USER, session.user.id);
 } else sessionStorage.removeItem(LINK_USER);
 sessionStorage.setItem(PROVIDER, action);
 const options = { redirectTo: callback.href };
 const { error } = action === "link"
   ? await googleAuth.linkIdentity({ provider: "github", options })
   : await googleAuth.signInWithOAuth({ provider: action, options });
 if (error) {
   sessionStorage.removeItem(PROVIDER);
   sessionStorage.removeItem(LINK_USER);
   if (error.code === "manual_linking_disabled") throw Error("Привязка аккаунтов выключена в настройках Supabase.");
   throw error;
 }
}

async function restoreGoogleSession() {
 const callback = new URL(location.href);
 const returning = callback.searchParams.has(GOOGLE_CALLBACK);
 const editorReturn = callback.searchParams.get("editor_grant");
 if (editorReturn) history.replaceState(null, "", callback.pathname);
 const code = callback.searchParams.get("code");
 const providerError = callback.searchParams.get("error_description");
 const errorCode = callback.searchParams.get("error_code");
 const action = sessionStorage.getItem(PROVIDER);
 const linkUser = sessionStorage.getItem(LINK_USER);
 if (returning) {
   sessionStorage.removeItem(PROVIDER);
   sessionStorage.removeItem(LINK_USER);
   history.replaceState(null, "", callback.pathname);
 }
 [googleAuth] = await Promise.all([loadGoogleAuth(), readProviders()]);

 if (returning && !code) {
   // A failed link leaves the current sign-in as it was.
   const { data } = await googleAuth.getSession();
   if (data.session) { keep(data.session, cfg()); await rememberEditorLogin(); }
   if (errorCode === "identity_already_exists") throw Error("Этот GitHub уже привязан к другому аккаунту тренажёров. Скачайте резервную копию прогресса и обратитесь к владельцу сайта.");
   throw Error(providerError || (PROVIDER_NAMES[action] || "Сервис входа") + " не завершил вход. Попробуйте ещё раз.");
 }
 const { data, error } = returning
   ? await googleAuth.exchangeCodeForSession(code)
   : await googleAuth.getSession();
 if (error) throw error;
 if (data.session) {
   keep(data.session, cfg());
   if (returning && action === "link" && (!linkUser || data.session.user.id !== linkUser || !githubIdentity())) {
     throw Error("Не удалось подтвердить привязку к прежнему аккаунту. Прогресс не синхронизирован.");
   }
   await rememberEditorLogin(returning ? action : null);
   status(action === "link" && returning ? "GitHub привязан. Прогресс остался прежним." : "Вход выполнен. Можно синхронизировать прогресс.");
   if (returning && action !== "link") await sync();
   if (editorEligible && inDraftAccount) {
     await prepareEditorGrant(false, Boolean(editorReturn));
     if (editorReturn === "denied") $("editor-status").textContent = "Разрешение редактора отменено. Вы можете подготовить доступ вручную.";
     else if (editorReturn === "error") $("editor-status").textContent = "GitHub не подтвердил доступ. Вы можете подготовить доступ вручную.";
   }
 } else {
   editorEligible = false;
   localStorage.removeItem(EDITOR_LOGIN);
   status(githubEnabled ? "Войдите через Google или GitHub, чтобы синхронизировать прогресс." : "Войдите через Google, чтобы синхронизировать прогресс.");
 }
}

async function token(){
 if (googleEnabled) {
   const { data, error } = await googleAuth.getSession();
   if (error) throw error;
   if (!data.session) {
     session = null;
     throw Error("Сессия истекла. Войдите снова.");
   }
   keep(data.session, cfg());
   return session.access_token;
 }
if(!active())throw Error("Сначала войдите.");if(session.expires_at*1000<Date.now()+60000){keep(await request("/auth/v1/token?grant_type=refresh_token",{method:"POST",body:JSON.stringify({refresh_token:session.refresh_token})}),cfg())}return session.access_token}
async function auth(signup){const c=cfg(),email=$("email").value.trim(),password=$("password").value;if(!email||password.length<6)throw Error("Введите email и пароль (не менее 6 символов).");const r=await request(signup?"/auth/v1/signup":"/auth/v1/token?grant_type=password",{method:"POST",body:JSON.stringify({email,password})});$("password").value="";localStorage.setItem(CONFIG,JSON.stringify(c));if(!r.access_token){status("Подтвердите email, затем войдите.");return}keep(r,c);status("Вход выполнен. Нажмите «Синхронизировать все тренажёры».")}
async function sync() {
 await token();
 const result = await synchronize({ settings: cfg(), session, requireOwner: googleEnabled, manual: true });
 if (result === "consent") {
   status("Локальный прогресс сохранён. Когда будете готовы, нажмите «Синхронизировать все тренажёры».");
 } else if (result === "pending") {
   status("Облачная копия сохранена. Более свежие локальные правки будут отправлены при следующей синхронизации.");
 } else {
   status("Все тренажёры синхронизированы: " + new Date().toLocaleString("ru-RU"));
 }
}
async function run(fn){if(busy)return;busy=true;render();try{await fn()}catch(e){status("Ошибка: "+e.message)}finally{busy=false;render()}}
if ($("google")) $("google").onclick = () => run(() => startOAuth("google"));
$("github").onclick = () => run(() => startOAuth("github"));
$("link-github").onclick = () => run(() => startOAuth("link"));
$("login").onclick = () => run(() => auth(false));
$("signup").onclick = () => run(() => auth(true));
$("sync").onclick = () => run(async () => { await sync(); await prepareEditorGrant(); });
$("editor-authorize").onclick = () => run(() => prepareEditorGrant(true));
$("logout").onclick = () => run(async () => {
 if (googleEnabled) {
   const { error } = await googleAuth.signOut({ scope: "local" });
   if (error) throw error;
   localStorage.removeItem(EDITOR_LOGIN);
   editorAuth?.clearEditorSession();
   if(editorAuth){sessionStorage.removeItem(editorAuth.flowKey);sessionStorage.removeItem(editorAuth.autoKey);}
 } else {
   if (active()) await request("/auth/v1/logout", { method: "POST" }, session.access_token);
   sessionStorage.removeItem(SESSION);
 }
 session = null;
 editorEligible = false;
 editorGrantReady = false;
 status("Вы вышли. Локальный прогресс сохранён.");
});
$("backup").onclick=()=>{try{download({version:1,progress:snapshot()},"all-trainers-progress.json");status("Резервная копия подготовлена.")}catch(e){status(e.message)}};
$("import").onchange=async e=>{try{const f=e.target.files[0];if(!f)return;const j=JSON.parse(await f.text());if(j.version!==1)throw Error("Неверная версия файла");const remote=cleanSnapshot(j.progress),local=snapshot();const combined=merge({},local,remote,[],(p,l,r)=>{const a=prompt("Конфликт "+(labels[p[0]]||p[0])+" / "+p.slice(1).join(" → ")+"\n1 — локальные данные, 2 — файл, отмена — прервать","");if(a==="1")return l;if(a==="2")return r;throw Error("Импорт отменён")});apply(cleanSnapshot(combined));status("Прогресс объединён. Откройте тренажёры заново.");render()}catch(err){status(err.message)}finally{e.target.value=""}};
$("url").oninput = $("key").oninput = render;
if (googleEnabled) {
 status("Подключаем вход…");
 run(restoreGoogleSession);
} else {
 render();
}
})();
