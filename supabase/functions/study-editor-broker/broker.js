// All privileged operations are mediated here; no arbitrary GitHub route or bearer response.
const OWNER_ID="187179572", REPO_ID=1497448477, REPO="/repos/shafed/study-trainers";
const ORIGIN="https://shafed.github.io";
const MAX_BODY=256*1024, MAX_FIELD=64*1024;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA=/^[0-9a-f]{40}$/i;
const OWNER_MESSAGE="Войдите через GitHub с аккаунтом shafed.";
const subjects=new Set(["matan","diffeq","mots","java","scilab","electrical","glossary"]);
class Fault extends Error {constructor(status,message){super(message);this.status=status;}}
const fail=(status,message)=>{throw new Fault(status,message)};
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x);
const exactly=(x,keys)=>plain(x)&&Object.keys(x).length===keys.length&&keys.every(k=>Object.hasOwn(x,k));
const headers={"Access-Control-Allow-Origin":ORIGIN,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"authorization, apikey, content-type","Cache-Control":"no-store","Vary":"Origin","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...headers,"Content-Type":"application/json; charset=utf-8"}});
const encode64=bytes=>{
 let binary="";for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(binary);
};
const b64url=bytes=>encode64(bytes).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
const bytes64=s=>Uint8Array.from(atob(s.replaceAll("-","+").replaceAll("_","/")),x=>x.charCodeAt(0));
const utf8=new TextEncoder();
const decodeText=s=>new TextDecoder("utf-8",{fatal:true}).decode(bytes64(s));
async function bodyJson(req){
 if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))fail(415,"Нужен JSON.");
 const size=Number(req.headers.get("content-length")||0);
 if(size>MAX_BODY)fail(413,"Слишком большой запрос.");
 const reader=req.body?.getReader();
 if(!reader)fail(400,"Пустой запрос.");
 let n=0;const chunks=[];
 try{while(true){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>MAX_BODY)fail(413,"Слишком большой запрос.");chunks.push(value);}}
 finally{try{await reader.cancel()}catch{}}
 const flat=new Uint8Array(n);let offset=0;for(const c of chunks){flat.set(c,offset);offset+=c.length;}
 try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(flat));}catch{fail(400,"Некорректный JSON.");}
}
const TAG=/<\/?[A-Za-z][\w-]*(?:\s+[^<>]*?)?\/?>/g;
// The existing parser preserves recognized tags. Also reject new malformed HTML,
// which otherwise could be interpreted as a tag by the browser but missed by TAG.
function rawMarkup(text){return (text.replace(TAG,"").match(/<(?:[A-Za-z!/?]|\s+[A-Za-z!/?])[^>\r\n]*>?/g)||[]);}
function safeEdits(cards,submitted){
 if(!Array.isArray(submitted)||submitted.length<1||submitted.length>100)fail(400,"Нужны изменения полей карточек.");
 const edits=new Map(),keys=new Set();
 for(const item of submitted){
  if(!exactly(item,["key","field","value"])||typeof item.key!=="string"||item.key.length>100||!Number.isInteger(item.field)||typeof item.value!=="string"||utf8.encode(item.value).length>MAX_FIELD)fail(400,"Некорректное поле.");
  const card=cards.find(c=>c.key===item.key),field=card?.fields[item.field];
  if(!field||edits.has(field))fail(400,"Поле не найдено или повторяется."); 
  // Source URLs can be interpolated into href attributes by trainer templates.
  if(/^https?:\/\//i.test(field.value)&&item.value!==field.value){
   if(/[\s"'<>\\\x00-\x1f]/.test(item.value))fail(400,"Некорректная ссылка.");
   let url;try{url=new URL(item.value)}catch{fail(400,"Некорректная ссылка.")}
   if(!["https:","http:"].includes(url.protocol)||url.username||url.password)fail(400,"Разрешены только HTTP(S) ссылки.");
  }
  const riskyScheme=/(?:javascript|vbscript)\s*:|data\s*:\s*(?:text\/html|image\/svg\+xml)/ig;
  if(JSON.stringify(item.value.match(riskyScheme)||[])!==JSON.stringify(field.value.match(riskyScheme)||[]))fail(400,"Недопустимая схема ссылки.");
  if(JSON.stringify(rawMarkup(item.value))!==JSON.stringify(rawMarkup(field.value)))fail(400,"Новые необработанные HTML-теги запрещены. Для сравнения используйте LaTeX \\lt/\\gt.");
  if(item.value!==field.value){edits.set(field,item.value);keys.add(card.key);}
 }
 if(!edits.size)fail(400,"Изменений нет.");
 return {edits,keys:[...keys]};
}
export function createBroker({fetcher,config,cardParser,signInstallJWT,loadPrivateKey,clock=()=>Date.now()}){
 let cached=null;
 const supabase=config.supabaseURL?.replace(/\/$/,"");
 const ghHeaders=token=>({Authorization:"Bearer "+token,Accept:"application/vnd.github+json","X-GitHub-Api-Version":"2022-11-28","User-Agent":"study-editor-broker"});
 const request=async(url,options={})=>{
  const result=await fetcher(url,{...options,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
  return result;
 };
 async function auth(req){
  const token=(req.headers.get("authorization")||"").match(/^Bearer ([A-Za-z0-9._-]{20,8192})$/i)?.[1];
  if(!token||!supabase||!config.anonKey)fail(401,OWNER_MESSAGE);
  const parts=token.split(".");
  if(parts.length!==3)fail(401,OWNER_MESSAGE);
  // Auth server validates the exact bearer first. Never trust a client-supplied UID/claims.
  const r=await request(supabase+"/auth/v1/user",{headers:{apikey:config.anonKey,Authorization:"Bearer "+token}});
  if(!r.ok)fail(r.status>=500?503:401,r.status>=500?"Сервис входа временно недоступен.":OWNER_MESSAGE);
  const user=await r.json();let claims;
  try{claims=JSON.parse(decodeText(parts[1]));}catch{fail(401,OWNER_MESSAGE)}
  if(!UUID.test(user?.id||"")||claims?.sub!==user.id||!UUID.test(claims?.session_id||"")||claims.role!=="authenticated"||!Number.isFinite(claims.exp)||claims.exp*1000<=clock())fail(401,OWNER_MESSAGE);
  // GoTrue serializes auth.identities.provider_id as "id" for API compatibility;
  // "identity_id" is the unrelated internal UUID. Never use user/identity metadata.
  if(!Array.isArray(user.identities)||!user.identities.some(i=>plain(i)&&i.provider==="github"&&String(i.provider_id??i.id)===OWNER_ID&&(!i.user_id||i.user_id===user.id)))fail(403,OWNER_MESSAGE);
  return {session:claims.session_id,user:user.id};
 }
 async function rpc(name,a){
  if(!config.serviceKey)fail(503,"Сервис редактора не настроен.");
  const r=await request(supabase+"/rest/v1/rpc/study_editor_"+name+"_session",{
   method:"POST",headers:{apikey:config.serviceKey,Authorization:"Bearer "+config.serviceKey,"Content-Type":"application/json"},
   body:JSON.stringify({p_session:a.session,p_user:a.user})});
  if(!r.ok)fail(503,"Сервис разрешений временно недоступен.");
  const value=await r.json();
  if(typeof value!=="boolean")fail(503,"Сервис разрешений временно недоступен.");
  return value;
 }
 async function requireGrant(a){if(!await rpc("has",a))fail(403,OWNER_MESSAGE);}
 async function installationToken(){
  if(cached&&cached.exp>clock()+60000)return cached.token;
  if(!/^\d+$/.test(config.installationId||"")||!config.appId||(!config.privateKey&&!loadPrivateKey))fail(503,"Сервис GitHub не настроен.");
  let privateKey=config.privateKey;
  if(!privateKey){try{privateKey=await loadPrivateKey()}catch{fail(503,"Сервис GitHub не настроен.")}}
  if(typeof privateKey!=="string"||!privateKey)fail(503,"Сервис GitHub не настроен.");
  const appJwt=await signInstallJWT(config.appId,privateKey,clock());
  const r=await request("https://api.github.com/app/installations/"+config.installationId+"/access_tokens",{method:"POST",headers:{...ghHeaders(appJwt),"Content-Type":"application/json"},body:JSON.stringify({repository_ids:[REPO_ID],permissions:{contents:"write"}})});
  if(!r.ok)fail(503,"GitHub не выдал ограниченное разрешение.");
  const grant=await r.json(),expires=Date.parse(grant.expires_at);
  if(typeof grant.token!=="string"||!Number.isFinite(expires)||expires<=clock()||expires>clock()+65*60000||grant.permissions?.contents!=="write"||Object.entries(grant.permissions).some(([k,v])=>k!=="contents"&&!(k==="metadata"&&v==="read"))||!Array.isArray(grant.repositories)||grant.repositories.length!==1||Number(grant.repositories[0].id)!==REPO_ID||grant.repositories[0].full_name!=="shafed/study-trainers")fail(503,"GitHub вернул неподходящее разрешение.");
  cached={token:grant.token,exp:expires};return cached.token;
 }
 async function github(path,body){
  const token=await installationToken();
  const r=await request("https://api.github.com"+REPO+path,{method:body?"PUT":"GET",headers:{...ghHeaders(token),...(body?{"Content-Type":"application/json"}:{})},...(body?{body:JSON.stringify(body)}:{})});
  if(r.status===401)cached=null;
  if(r.status===409||r.status===422)fail(409,"Файл изменился или GitHub отклонил изменение. Обновите карточку.");
  if(!r.ok)fail(r.status===404?404:503,r.status===404?"Карточка недоступна.":"GitHub временно недоступен.");
  return r.json();
 }
 async function source(subject,ref="main"){
  const data=await github("/contents/"+subject+"/index.html?ref="+encodeURIComponent(ref));
  if(data.type!=="file"||data.path!==subject+"/index.html"||!SHA.test(data.sha||"")||data.encoding!=="base64"||typeof data.content!=="string")fail(503,"Не удалось получить файл карточек.");
  return {sha:data.sha,content:data.content,encoding:"base64"};
 }
 async function history(subject){
  const data=await github("/commits?sha=main&path="+encodeURIComponent(subject+"/index.html")+"&per_page=20");
  if(!Array.isArray(data))fail(503,"История недоступна.");
  return data.filter(c=>SHA.test(c.sha||"")).map(c=>({sha:c.sha,commit:{author:{date:c.commit?.author?.date||""}}}));
 }
 return async req=>{
  try{
   if(req.headers.get("origin")!==ORIGIN)return response({error:"Недопустимый источник."},403);
   if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
   if(req.method!=="POST")fail(405,"Требуется POST.");
   const input=await bodyJson(req);
   if(!plain(input)||typeof input.action!=="string")fail(400,"Некорректная операция.");
   const a=await auth(req);
   if(input.action==="bind"){
    if(!exactly(input,["action","provider_token"])||typeof input.provider_token!=="string"||!/^gho_[A-Za-z0-9_]{20,500}$/.test(input.provider_token))fail(400,OWNER_MESSAGE);
    // Only the ordinary GitHub OAuth proof; never persist or return this token.
    const r=await request("https://api.github.com/user",{headers:ghHeaders(input.provider_token)});
    if(!r.ok)fail(403,OWNER_MESSAGE);
    if(String((await r.json()).id)!==OWNER_ID)fail(403,OWNER_MESSAGE);
    if(!await rpc("bind",a))fail(403,OWNER_MESSAGE);
    return response({allowed:true});
   }
   if(input.action==="status"){
    if(!exactly(input,["action"]))fail(400,"Некорректная операция.");
    return response({allowed:await rpc("has",a)});
   }
   if(input.action==="revoke"){
    if(!exactly(input,["action"]))fail(400,"Некорректная операция.");
    await rpc("revoke",a);return response({allowed:false});
   }
   const subject=input.subject;
   if(!subjects.has(subject))fail(400,"Неверный тренажёр.");
   await requireGrant(a);
   if(input.action==="read"){
    if(!exactly(input,["action","subject"]))fail(400,"Некорректная операция.");
    return response(await source(subject));
   }
   if(input.action==="history"){
    if(!exactly(input,["action","subject"]))fail(400,"Некорректная операция.");
    return response(await history(subject));
   }
   if(input.action==="version"){
    if(!exactly(input,["action","subject","sha"])||!SHA.test(input.sha||""))fail(400,"Неверная версия.");
    if(!(await history(subject)).some(c=>c.sha===input.sha))fail(400,"Версия не входит в историю main этой карточки.");
    return response(await source(subject,input.sha));
   }
   if(input.action==="save"){
    if(!exactly(input,["action","subject","expectedSha","edits"])||!SHA.test(input.expectedSha||""))fail(400,"Некорректная запись.");
    const current=await source(subject);
    if(current.sha!==input.expectedSha)fail(409,"Файл в main изменился. Обновите карточку.");
    const old=decodeText(current.content),cards=cardParser.scan(old,subject);
    const {edits,keys}=safeEdits(cards,input.edits);let next;
    try{next=cardParser.patch(old,subject,cards,edits);}catch{fail(400,"Изменения не прошли проверку структуры карточек.");}
    if(next===old)fail(400,"Изменений нет.");
    // Re-check the live session immediately before the only permitted write.
    await requireGrant(a);
    const result=await github("/contents/"+subject+"/index.html",{message:"[editor] "+subject+": "+keys.join(", ").replace(/[\x00-\x1f\x7f]/g," ").slice(0,140),branch:"main",sha:current.sha,content:encode64(utf8.encode(next))});
    if(!SHA.test(result.content?.sha||"")||!SHA.test(result.commit?.sha||""))fail(503,"GitHub вернул неполное подтверждение.");
    return response({content:{sha:result.content.sha},commit:{sha:result.commit.sha}});
   }
   fail(400,"Неизвестная операция.");
  }catch(e){return e instanceof Fault?response({error:e.message},e.status):response({error:"Сервис редактора временно недоступен."},503);}
 };
}
export async function makeAppJWT(appId,pem,now){
 // GitHub downloads PKCS#1 RSA PEM; wrap that DER in PKCS#8 without exporting or logging it.
 const keyText=pem.replace(/\\n/g,"\n").trim();
 const match=/^-----BEGIN (RSA PRIVATE KEY|PRIVATE KEY)-----([\s\S]+?)-----END \1-----$/.exec(keyText);
 if(!match)throw Error("Invalid key format");
 let der=bytes64(match[2].replace(/\s/g,""));
 if(match[1]==="RSA PRIVATE KEY"){
   const cat=(...parts)=>{const a=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){a.set(p,at);at+=p.length}return a};
   const length=n=>{if(n<128)return Uint8Array.of(n);const octets=[];for(;n;n=Math.floor(n/256))octets.unshift(n%256);return Uint8Array.of(0x80|octets.length,...octets)};
   const tlv=(tag,value)=>cat(Uint8Array.of(tag),length(value.length),value);
   // PrivateKeyInfo: version 0, rsaEncryption OID + NULL, OCTET STRING of RSAPrivateKey.
   const rsaAlgorithm=Uint8Array.of(0x30,0x0d,0x06,0x09,0x2a,0x86,0x48,0x86,0xf7,0x0d,0x01,0x01,0x01,0x05,0x00);
   if(der[0]!==0x30)throw Error("Invalid RSA key");
   der=tlv(0x30,cat(Uint8Array.of(0x02,0x01,0x00),rsaAlgorithm,tlv(0x04,der)));
 }
 const key=await crypto.subtle.importKey("pkcs8",der,{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const seconds=Math.floor(now/1000);
 const unsigned=b64url(utf8.encode(JSON.stringify({alg:"RS256",typ:"JWT"})))+"."+b64url(utf8.encode(JSON.stringify({iat:seconds-60,exp:seconds+540,iss:String(appId)})));
 return unsigned+"."+b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,utf8.encode(unsigned))));
}
