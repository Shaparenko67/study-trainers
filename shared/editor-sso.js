/* Browser SSO: the existing persistent Supabase session is the only credential. */
(() => {
"use strict";
const OWNER_MESSAGE="Войдите через GitHub с аккаунтом shafed.";
const isGithubProof=value=>typeof value==="string"&&/^gho_[A-Za-z0-9_]{20,500}$/.test(value);
function clearLegacy(){
 // Remove the previous tab-only repository bearer, not Supabase's session or progress.
 try{for(const k of ["study-editor:github:pkce","study-editor:github:tab-session","study-editor:github:auto"])sessionStorage.removeItem(k)}catch{}
 try{for(const k of ["study-editor:github-login","study-editor:github:auto-disabled"])localStorage.removeItem(k)}catch{}
}
clearLegacy();
async function currentSession(explicit){
 if(explicit?.access_token)return explicit;
 const auth=await window.TrainerSync.loadGoogleAuth();
 const {data,error}=await auth.getSession();
 if(error||!data?.session?.access_token)throw Object.assign(Error(OWNER_MESSAGE),{status:401});
 return data.session;
}
async function send(session,body){
 const {url,key}=window.TrainerSync.config;
 const result=await fetch(url+"/functions/v1/study-editor-broker",{
  method:"POST",cache:"no-store",credentials:"omit",redirect:"error",signal:AbortSignal.timeout(25000),
  headers:{apikey:key,Authorization:"Bearer "+session.access_token,"Content-Type":"application/json"},
  body:JSON.stringify(body)
 });
 let data;try{data=await result.json()}catch{data={}}
 if(!result.ok)throw Object.assign(Error(result.status===401||result.status===403?OWNER_MESSAGE:data.error||"Сервис редактора временно недоступен."),{status:result.status});
 return data;
}
async function bind(session){
 if(!isGithubProof(session.provider_token))return false;
 // The server verifies both Supabase session and numeric GitHub ID. No provider proof is retained here.
 try{return (await send(session,{action:"bind",provider_token:session.provider_token})).allowed===true;}
 catch(e){if(e.status===401||e.status===403)return false;throw e}
}
async function status(explicit){
 try{
  const session=await currentSession(explicit);
  const state=await send(session,{action:"status"});
  if(state.allowed===true)return true;
  return bind(session);
 }catch(e){if(e.status===401||e.status===403)return false;throw e}
}
async function call(body,{allowBind=false}={}){
 const session=await currentSession();
 try{return await send(session,body)}
 catch(e){
  // Existing sessions from before rollout may still have the ordinary GitHub proof.
  // Never send a Google token or start a second OAuth flow.
  if(allowBind&&body.action==="read"&&e.status===403&&await bind(session))return send(session,body);
  throw e;
 }
}
async function revoke(explicit){
 try{return await send(await currentSession(explicit),{action:"revoke"})}catch(e){if(e.status!==401&&e.status!==403)throw e}
}
window.StudyEditorSSO=Object.freeze({status,call,revoke});
})();
