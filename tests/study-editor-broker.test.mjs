import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { createBroker, makeAppJWT } from "../supabase/functions/study-editor-broker/broker.js";
import * as cardParser from "../supabase/functions/study-editor-broker/cards-parser.js";

const origin="https://shafed.github.io";
const base="https://fixture.supabase.co";
const user="00000000-0000-4000-8000-000000000001";
const sid="00000000-0000-4000-8000-000000000002";
const otherSid="00000000-0000-4000-8000-000000000003";
const oldSha="1".repeat(40),nextSha="2".repeat(40),commitSha="3".repeat(40);
const bankSha="4".repeat(40),bankCommitSha="5".repeat(40);
const now=Date.now();
const source='<script>const T=[{"n":1,"t":"Числовой ряд","s":"Определение","p":"Доказательство","refs":[["https://example.com","Источник"]]}];</script>';
const bankSource=source.replace(/^<script>|<\/script>$/g,"");
const migratedIndex='<html><head><meta name="trainer-card-source" content="bank.js"></head><body><script src="bank.js"></script></body></html>';
const bearer=(s=sid,exp=now/1000+3600)=>"fake."+Buffer.from(JSON.stringify({sub:user,session_id:s,role:"authenticated",exp})).toString("base64url")+".signature";
const provider_token="gho_"+"x".repeat(32); // Synthetic non-secret proof.
const appBearer="synthetic-installation-token";
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json"}});
function fixture(opt={}){
 const grants=new Set(),live=new Set([sid,otherSid]),calls=[],writes=[];let bankReads=0;
 const mock=async(url,params={})=>{
  calls.push({url,method:params.method||"GET"});
  assert.equal(params.redirect,"error");
  if(url===base+"/auth/v1/user")return opt.badAuth?response({},401):response({id:user,user_metadata:{provider_id:"187179572"},identities:opt.identityShape??[{provider:"github",identity_id:"00000000-0000-4000-8000-000000000004",id:opt.wrongIdentity?"123":"187179572",user_id:user,identity_data:{sub:"187179572"}}]});
  if(url.startsWith(base+"/rest/v1/rpc/study_editor_")){
   assert.equal(params.headers.apikey,"fixture-service");
   const body=JSON.parse(params.body),s=body.p_session;
   assert.equal(body.p_user,user);
   if(url.includes("_bind_session")){if(live.has(s)&&!opt.dbOwnerDenied)grants.add(s);return response(live.has(s)&&!opt.dbOwnerDenied); }
   if(url.includes("_has_session"))return response(grants.has(s)&&live.has(s)&&!opt.dbOwnerDenied);
   if(url.includes("_revoke_session")){grants.delete(s);return response(true);}
  }
  if(url==="https://api.github.com/user"){
   assert.equal(params.headers.Authorization,"Bearer "+provider_token);
   return response({id:opt.wrongProof?123:187179572});
  }
  if(url==="https://api.github.com/app/installations/1/access_tokens"){
   assert.deepEqual(JSON.parse(params.body),{repository_ids:[1497448477],permissions:{contents:"write"}});
   return response({token:appBearer,expires_at:new Date(now+3600000).toISOString(),permissions:{contents:"write",metadata:"read",...(opt.broad?{issues:"write"}:{})},repositories:[{id:1497448477,full_name:"shafed/study-trainers"}]});
  }
  if(url==="https://api.github.com/graphql"){
   assert.equal(params.headers.Authorization,"Bearer "+appBearer);assert.equal(params.method,"POST");
   const body=JSON.parse(params.body),input=body.variables.input;
   assert.match(body.query,/createCommitOnBranch/);assert.equal(input.expectedHeadOid,bankCommitSha);
   assert.deepEqual(input.branch,{repositoryNameWithOwner:"shafed/study-trainers",refName:"refs/heads/main"});
   assert.equal(input.fileChanges.additions.length,1);assert.equal(input.fileChanges.additions[0].path,"matan/bank.js");
   if(opt.rollback)return response({errors:[{type:"STALE_DATA",message:"expected head changed"}]});
   writes.push({content:input.fileChanges.additions[0].contents});
   return response({data:{createCommitOnBranch:{commit:{oid:commitSha}}}});
  }
  if(url.startsWith("https://api.github.com/repos/shafed/study-trainers/")){
   assert.equal(params.headers.Authorization,"Bearer "+appBearer);
   if(url.endsWith("/git/ref/heads/main"))return response({object:{type:"commit",sha:bankCommitSha}});
   if(url.includes("/commits?")){
    const bank=decodeURIComponent(url).includes("path=matan/bank.js");
    return response(bank&&opt.migrated?[{sha:bankCommitSha,commit:{author:{date:"2026-12-28T00:00:00Z"},message:"Move bank"}}]:
      bank?[]:[{sha:commitSha,commit:{author:{date:"2026-12-27T00:00:00Z",email:"private-fixture"}}}]);
   }
   if(params.method==="PUT"){
    assert.equal(url,"https://api.github.com/repos/shafed/study-trainers/contents/matan/"+(opt.migrated?"bank.js":"index.html"));
    const data=JSON.parse(params.body);writes.push(data);
    assert.equal(data.branch,"main");assert.equal(data.sha,opt.migrated?bankSha:oldSha);
    return response({content:{sha:nextSha},commit:{sha:commitSha}});
   }
   const match=url.match(/\/contents\/matan\/(index\.html|bank\.js)\?ref=(main|[0-9a-f]{40})$/);assert.ok(match,url);
   const name=match[1],ref=match[2];
   if(name==="bank.js"){assert.equal(ref,bankCommitSha);bankReads++;return response({type:"file",path:"matan/bank.js",sha:bankSha,encoding:"base64",content:Buffer.from(bankSource).toString("base64")});}
   const active=opt.migrated&&ref!==commitSha&&!(opt.rollback&&bankReads>0);
   return response({type:"file",path:"matan/index.html",sha:oldSha,encoding:"base64",content:Buffer.from(active?migratedIndex:source).toString("base64")});
  }
  throw Error("Unexpected route "+url);
 };
 const handler=createBroker({fetcher:mock,config:{supabaseURL:base,anonKey:"fixture-anon",serviceKey:"fixture-service",appId:"fixture-app",installationId:"1",privateKey:opt.useVault?undefined:"fixture-key"},cardParser,signInstallJWT:async(_id,key)=>{assert.equal(key,opt.useVault?"fixture-vault-key":"fixture-key");return "fixture-app-jwt"},loadPrivateKey:async()=>{calls.push({url:"private:getter",method:"SELECT"});if(opt.vaultError)throw Error("fixture-error");return "fixture-vault-key"},clock:()=>now});
 const post=(body,t=bearer(),from=origin)=>handler(new Request("https://fixture.invalid",{method:"POST",headers:{Origin:from,Authorization:"Bearer "+t,"Content-Type":"application/json"},body:JSON.stringify(body)}));
 const bind=()=>post({action:"bind",provider_token});
 return{post,bind,grants,live,calls,writes};
}
const edit={key:"№1",field:0,value:"Числовые ряды"};
const save={action:"save",subject:"matan",expectedSha:oldSha,edits:[edit]};
test("owner binding is session specific and survives repeated requests, not another session",async()=>{
 const x=fixture();assert.equal((await x.post({action:"read",subject:"matan"})).status,403);
 assert.deepEqual(await (await x.post({action:"status"})).json(),{allowed:false});
 assert.deepEqual(await (await x.bind()).json(),{allowed:true});
 assert.deepEqual(await (await x.post({action:"status"})).json(),{allowed:true});
 assert.equal((await x.post({action:"read",subject:"matan"},bearer(otherSid))).status,403);
 const r=await x.post({action:"read",subject:"matan"});assert.equal(r.status,200);assert.ok(!(await r.text()).includes(appBearer));
});
test("no authentication, wrong identity, wrong proof and expired JWT fail closed",async()=>{
 assert.equal((await fixture().post({action:"status"},"wrong")).status,401);
 assert.equal((await fixture({badAuth:true}).bind()).status,401);
 assert.equal((await fixture({wrongIdentity:true}).bind()).status,403);
 assert.equal((await fixture({wrongProof:true}).bind()).status,403);
 assert.equal((await fixture().post({action:"status"},bearer(sid,now/1000-1))).status,401);
 assert.equal((await fixture().post({action:"bind",provider_token:"google_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"})).status,400);
});
test("revoked and ended sessions cannot read/write even with valid JWT",async()=>{
 const x=fixture();await x.bind();x.live.delete(sid);assert.equal((await x.post(save)).status,403);assert.equal(x.writes.length,0);
 const y=fixture();await y.bind();assert.equal((await y.post({action:"revoke"})).status,200);assert.equal((await y.post(save)).status,403);
});
test("save only reconstructs selected field from main expected SHA; no arbitrary body/path/branch",async()=>{
 const x=fixture();await x.bind();const r=await x.post(save);assert.equal(r.status,200);assert.deepEqual(await r.json(),{content:{sha:nextSha},commit:{sha:commitSha}});
 assert.equal(x.writes.length,1);const actual=Buffer.from(x.writes[0].content,"base64").toString();
 assert.equal(actual,source.replace("Числовой ряд","Числовые ряды"));
 for(const bad of [{...save,branch:"stable"},{...save,subject:"../shared"},{...save,expectedSha:commitSha},{...save,edits:[{...edit,field:999}]},{...save,edits:[edit,edit]},{...save,edits:[{...edit,value:"<svg/onload=alert(1)>"}]},{...save,edits:[{...edit,value:"</script><script>alert(1)</script>"}]},{...save,edits:[{key:"№1",field:2,value:"javascript:alert(1)"}]},{...save,content:"arbitrary"}]){
  assert.ok([400,409].includes((await x.post(bad)).status));
 }assert.equal(x.writes.length,1);
});
test("GitHub token minted only with exact repository and permission response; no broad token",async()=>{
 const x=fixture({broad:true});await x.bind();assert.equal((await x.post(save)).status,503);assert.equal(x.writes.length,0);
 assert.ok(x.calls.some(c=>c.url.includes("/access_tokens")));
});
test("history only main topic and no private author email; version must be in returned history",async()=>{
 const x=fixture();await x.bind();const r=await x.post({action:"history",subject:"matan"});assert.equal(r.status,200);assert.ok(!(await r.text()).includes("private-fixture"));
 assert.equal((await x.post({action:"version",subject:"matan",sha:oldSha})).status,400);
 assert.equal((await x.post({action:"version",subject:"matan",sha:commitSha})).status,200);
});
test("CORS and oversized/unknown endpoint fail closed",async()=>{
 const x=fixture();assert.equal((await x.post({action:"status"},bearer(),"https://other.invalid")).status,403);
 assert.equal((await x.post({action:"anything",url:"https://evil.invalid"})).status,400);
 assert.equal((await x.post({action:"status",padding:"x".repeat(270*1024)})).status,413);
 assert.equal(x.calls.length,1); // only unknown action got as far as verified identity
});
test("server app JWT uses ephemeral generated RSA test key, never production key",async()=>{
 const pair=await crypto.subtle.generateKey({name:"RSASSA-PKCS1-v1_5",modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:"SHA-256"},true,["sign","verify"]);
 const pkcs8=Buffer.from(await crypto.subtle.exportKey("pkcs8",pair.privateKey)).toString("base64");
 const jwt=await makeAppJWT("fixture-app","-----BEGIN PRIVATE KEY-----\n"+pkcs8+"\n-----END PRIVATE KEY-----",now);
 const [header,payload,sig]=jwt.split(".");assert.equal(JSON.parse(Buffer.from(header,"base64url")).alg,"RS256");
 const claims=JSON.parse(Buffer.from(payload,"base64url"));assert.equal(claims.iss,"fixture-app");assert.ok(claims.exp-now/1000<600);
 assert.equal(await crypto.subtle.verify("RSASSA-PKCS1-v1_5",pair.publicKey,Buffer.from(sig,"base64url"),new TextEncoder().encode(header+"."+payload)),true);
});

test("GitHub downloaded PKCS#1 and PKCS#8 PEM both sign a valid RS256 JWT",async()=>{
 const {privateKey,publicKey}=generateKeyPairSync("rsa",{modulusLength:2048});
 for(const type of ["pkcs1","pkcs8"]){
  const pem=privateKey.export({format:"pem",type}).toString();
  const jwt=await makeAppJWT("fixture-app",pem,now);
  const [header,payload,sig]=jwt.split(".");
  assert.equal(verify("RSA-SHA256",Buffer.from(header+"."+payload),publicKey,Buffer.from(sig,"base64url")),true);
 }
 await assert.rejects(makeAppJWT("fixture-app","-----BEGIN RSA PRIVATE KEY-----\nAA==\n-----END RSA PRIVATE KEY-----",now));
});

test("Vault fallback is called only on server when env key is absent; failure never exposes a secret",async()=>{
 const x=fixture({useVault:true});await x.bind();assert.equal((await x.post({action:"status"})).status,200);assert.ok(!x.calls.some(c=>c.url==="private:getter"));const r=await x.post({action:"read",subject:"matan"});assert.equal(r.status,200);assert.ok(!(await r.text()).includes("fixture-vault-key"));assert.equal((await x.post({action:"read",subject:"matan"})).status,200);assert.equal(x.calls.filter(c=>c.url==="private:getter").length,1);
 const y=fixture({useVault:true,vaultError:true});await y.bind();assert.equal((await y.post({action:"read",subject:"matan"})).status,503);assert.ok(!y.calls.some(c=>c.url.includes("/access_tokens")));
});

test("GoTrue API identity id is immutable provider ID; DB owner check remains mandatory",async()=>{
 const actual=fixture();assert.equal((await actual.bind()).status,200);
 const legacy=fixture({identityShape:[{provider:"github",provider_id:"187179572",user_id:user}]});assert.equal((await legacy.bind()).status,200);
 for(const identity of [
   {provider:"github",id:"123",identity_id:"187179572",identity_data:{sub:"187179572"},user_id:user},
   {provider:"github",provider_id:"123",id:"187179572",user_id:user},
   {provider:"github",id:"187179572",user_id:otherSid},
   {provider:"google",id:"187179572",user_id:user}
 ])assert.equal((await fixture({identityShape:[identity]}).bind()).status,403);
 const dbDenied=fixture({dbOwnerDenied:true});assert.equal((await dbDenied.bind()).status,403);
 assert.equal((await dbDenied.post({action:"read",subject:"matan"})).status,403);assert.equal(dbDenied.writes.length,0);
});

test("migrated bank is read at one commit: old history, path CAS, and rollback guard",async()=>{
 const x=fixture({migrated:true});await x.bind();
 const r=await (await x.post({action:"read",subject:"matan"})).json();assert.equal(r.path,"matan/bank.js");assert.equal(r.sha,bankSha);
 const histories=await (await x.post({action:"history",subject:"matan"})).json();assert.deepEqual(histories.map(c=>c.sha),[bankCommitSha,commitSha]);
 const prior=await (await x.post({action:"version",subject:"matan",sha:commitSha})).json();assert.equal(prior.path,"matan/index.html");
 const recent=await (await x.post({action:"version",subject:"matan",sha:bankCommitSha})).json();assert.equal(recent.path,"matan/bank.js");
 assert.equal((await x.post({...save,expectedSha:bankSha,expectedPath:"matan/index.html"})).status,409);
 assert.equal((await x.post({...save,expectedSha:bankSha,expectedPath:"../shared/sync.js"})).status,400);
 assert.equal((await x.post({...save,expectedSha:bankSha,expectedPath:"matan/bank.js"})).status,200);
 assert.equal(x.writes.length,1);assert.equal(Buffer.from(x.writes[0].content,"base64").toString(),bankSource.replace("Числовой ряд","Числовые ряды"));
 const y=fixture({migrated:true,rollback:true});await y.bind();
 assert.equal((await y.post({...save,expectedSha:bankSha,expectedPath:"matan/bank.js"})).status,409);assert.equal(y.writes.length,0);
});
test("source marker is explicit, unique and restricted to bank.js",()=>{
 assert.equal(cardParser.sourcePath("matan",source),"matan/index.html");
 assert.equal(cardParser.sourcePath("matan",migratedIndex),"matan/bank.js");
 assert.throws(()=>cardParser.sourcePath("matan",migratedIndex.replace('content="bank.js"','content="../shared/sync.js"')));
 assert.throws(()=>cardParser.sourcePath("matan",migratedIndex.replace('</head>','<meta name="trainer-card-source" content="bank.js"></head>')));
 assert.equal(cardParser.sourcePath("matan",'<head><script>const x="<meta name=\"trainer-card-source\" content=\"bank.js\">";</script></head>'),"matan/index.html");
});
