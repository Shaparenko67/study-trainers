#!/usr/bin/env node
/* Immutable Pages asset names with a migration floor for pre-fingerprint HTML.
 * Recreate recent release assets from Git blobs, not from an unverified remote URL.
 * Keep raw legacy paths at the selected pre-migration release. This ensures
 * cached HTML remains functional after a deployment without runtime fallbacks.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),cp=require('node:child_process');
const posix=path.posix;
const LEGACY_SESSION='2ed2eaedf9857ab08c8618990bd1ea23b190d1a0';
const LEGACY_STABLE='93efdd22050757a11e135b93079a4b032a32d730';
const PUBLIC=['shared','matan','diffeq','mots','electrical','scilab','java','glossary','account','archive'];
const eligible=p=>PUBLIC.includes(p.split('/')[0])&&!p.startsWith('shared/vendor/')&&!p.startsWith('archive/files/')&&/^(?:[\w.-]+\/)+[\w.-]+\.(?:js|css)$/.test(p)&&!/\.[0-9a-f]{12,64}\.(?:js|css)$/.test(p);
const git=(...args)=>cp.execFileSync('git',args,{maxBuffer:24*1024*1024});
const hash=data=>crypto.createHash('sha256').update(data).digest('hex');
const fingerprint=(name,data,length=16)=>name.replace(/\.(js|css)$/,(_,ext)=>'.'+hash(data).slice(0,length)+'.'+ext);
function assetURL(filename,value,mapping){
 if(!value||/^(?:[a-z][a-z0-9+.-]*:|\/|#)/i.test(value))return value;
 const m=value.match(/^([^?#]+)(\?[^#]*)?(#.*)?$/);if(!m)return value;
 let decoded;try{decoded=decodeURIComponent(m[1])}catch{return value}
 const resolved=posix.normalize(posix.join(posix.dirname(filename),decoded));
 const target=mapping.get(resolved);if(!target)return value;
 const query=new URLSearchParams(m[2]||'');query.delete('v');
 return posix.relative(posix.dirname(filename),target)+(query.size?'?'+query.toString():'')+(m[3]||'');
}
function rewrite(html,filename,mapping){
 // Do not touch bank text, inline JavaScript, or ordinary links.
 return html.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>|<link\b[^>]*>/gi,block=>
   block.replace(/^<[^>]+>/,tag=>{
     let voice=false;
     const rewritten=tag.replace(/(\b(?:src|href)\s*=\s*)(["'])(.*?)\2/i,(_,attr,quote,value)=>{
       const target=assetURL(filename,value,mapping);
       voice=target!==value&&target.split(/[?#]/)[0].endsWith(posix.basename(mapping.get('shared/voice.js')||'!'));
       return attr+quote+target+quote;
     });
     const worker=mapping.get('shared/voice-worker.js');
     return voice&&worker?rewritten.replace(/>$/, ' data-worker-src="'+posix.basename(worker)+'">'):rewritten;
   }));
}
function tree(revision){
 return git('ls-tree','-r','-z',revision,'--',...PUBLIC).toString('utf8').split('\0').filter(Boolean).map(line=>{
   const m=line.match(/^\d+ blob ([0-9a-f]+)\t(.+)$/);return m&&eligible(m[2])?{oid:m[1],name:m[2]}:null;
 }).filter(Boolean);
}
function immutableWrite(root,name,data){
 const file=path.join(root,name);fs.mkdirSync(path.dirname(file),{recursive:true});
 if(fs.existsSync(file)){if(!fs.readFileSync(file).equals(data))throw Error('Asset fingerprint collision: '+name);return;}
 fs.writeFileSync(file,data);
}
function assemble(root,revision,legacy,{excludeSession=false}={}){
 const blobs=new Map(),assets=new Map(),seen=new Set();
 const read=oid=>{if(!blobs.has(oid))blobs.set(oid,git('cat-file','blob',oid));return blobs.get(oid)};
 const current=tree(revision);
 for(const {name,oid} of current){
   const data=read(oid),target=fingerprint(name,data);
   immutableWrite(root,target,data);assets.set(name,target);
 }
 // Pages caches HTML for minutes; retain seven days of actual first-parent
 // releases plus the immediately preceding one. Duplicate blobs are written once.
 const recent=git('rev-list','--first-parent','--since=7 days',revision).toString('utf8').trim().split(/\s+/).filter(Boolean);
 let previous;try{previous=git('rev-parse',revision+'^').toString('utf8').trim()}catch{}
 for(const rev of new Set([revision,legacy,previous,...recent].filter(Boolean))){
   for(const {name,oid} of tree(rev)){
     const key=name+':'+oid;if(seen.has(key))continue;seen.add(key);
     const data=read(oid);immutableWrite(root,fingerprint(name,data),data);
     // Older Pages builds only fingerprinted theme.css (12-character digest).
     if(name==='shared/theme.css')immutableWrite(root,fingerprint(name,data,12),data);
   }
 }
 function visit(dir){
   for(const ent of fs.readdirSync(dir,{withFileTypes:true})){
     const f=path.join(dir,ent.name),rel=path.relative(root,f).split(path.sep).join('/');
     if(ent.isDirectory()){
       if(rel.startsWith('.git')||rel.startsWith('tests')||rel.startsWith('tools')||excludeSession&&rel==='session')continue;
       visit(f);
     }else if(ent.isFile()&&ent.name.endsWith('.html')){
       const old=fs.readFileSync(f,'utf8'),next=rewrite(old,rel,assets);
       if(old!==next)fs.writeFileSync(f,next);
     }
   }
 }
 visit(root);
 // Raw URLs (including ?v=...) cannot be distinguished by Pages. Freeze those
 // that existed at the migration floor; new Pages HTML references immutable names.
 for(const {name,oid} of tree(legacy)){
   const f=path.join(root,name);fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,read(oid));
 }
 return {assets:assets.size,retained:seen.size};
}
if(require.main===module){
 const [site,stable,candidate]=process.argv.slice(2);
 if(!site||!/^\w{40}$/.test(stable)||!/^\w{40}$/.test(candidate))throw Error('Usage: version-shared-assets.cjs site stable-commit candidate-commit');
 console.log('Stable assets',assemble(site,stable,LEGACY_STABLE,{excludeSession:true}));
 console.log('Session assets',assemble(path.join(site,'session'),candidate,LEGACY_SESSION));
}
module.exports=Object.freeze({fingerprint,assetURL,rewrite,assemble,eligible,LEGACY_SESSION,LEGACY_STABLE});
