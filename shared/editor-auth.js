/* Same-tab GitHub App PKCE for the draft editor; no bearer ever enters localStorage. */
(() => {
"use strict";
const flowKey="study-editor:github:pkce",sessionKey="study-editor:github:tab-session";
const loginKey="study-editor:github-login",autoKey="study-editor:github:auto",autoDisabledKey="study-editor:github:auto-disabled";
const SESSION_MAX_MS=8*60*60*1000;
const redirect="https://shafed.github.io/study-trainers/session/shared/editor.html";
const accountReturn="https://shafed.github.io/study-trainers/session/account/";
function clearEditorSession(){try{sessionStorage.removeItem(sessionKey)}catch{}}
function rememberEditorSession(value,expiresIn){
 const ttl=Number(expiresIn),now=Date.now();
 const expiry=now+Math.min(SESSION_MAX_MS,Number.isFinite(ttl)&&ttl>0?ttl*1000:SESSION_MAX_MS);
 try{sessionStorage.setItem(sessionKey,JSON.stringify({token:value,expiry}))}catch{}
}
function readEditorSession(){
 try{const item=JSON.parse(sessionStorage.getItem(sessionKey));if(item&&typeof item.token==="string"&&item.token&&Number.isFinite(item.expiry)&&item.expiry>Date.now()&&item.expiry<=Date.now()+SESSION_MAX_MS)return item.token}catch{}
 clearEditorSession();return "";
}
function canAutoEnter(uid){
 try{
  const hint=JSON.parse(localStorage.getItem(loginKey)||"null");
  return hint?.provider==="github"&&hint.login==="shafed"&&hint.uid===uid&&typeof uid==="string"&&uid.length>0
   &&!localStorage.getItem(autoDisabledKey)&&!sessionStorage.getItem(autoKey);
 }catch{return false}
}
function blockAuto(){try{localStorage.setItem(autoDisabledKey,"1")}catch{};sessionStorage.setItem(autoKey,"1")}
function allowAuto(){try{localStorage.removeItem(autoDisabledKey)}catch{}}
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
const random=()=>base64url(crypto.getRandomValues(new Uint8Array(32)));
async function begin({query="subject=matan",returnToAccount=false,manual=false}={}){
 if(manual)allowAuto();
 sessionStorage.setItem(autoKey,"1");
 const verifier=random(),state=random();
 const code_challenge=base64url(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
 sessionStorage.setItem(flowKey,JSON.stringify({state,verifier,query,time:Date.now(),returnToAccount:returnToAccount===true}));
 const params=new URLSearchParams({client_id:"Iv23lidqQvoQNHZA87rs",redirect_uri:redirect,state,code_challenge,code_challenge_method:"S256",login:"shafed"});
 location.assign("https://github.com/login/oauth/authorize?"+params);
}
function returnToAccount(result){
 // Fixed destination only, never a URL supplied by the OAuth callback or storage.
 const status=result==="ok"?"ok":result==="denied"?"denied":"error";
 location.replace(accountReturn+"?editor_grant="+status);
}
window.StudyEditorAuth=Object.freeze({flowKey,sessionKey,loginKey,autoKey,clearEditorSession,rememberEditorSession,readEditorSession,canAutoEnter,blockAuto,begin,returnToAccount});
})();
