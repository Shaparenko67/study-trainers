#!/usr/bin/env node
/* Make canonical inline banks reviewable without moving the editor/broker's
 * source paths. Use the existing literal scanner; never transform values or run
 * subject code. Only insert newlines before top-level bank records.
 */
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const context={window:{},console};vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../shared/cards.js'),'utf8'),context);
const {scan,banks,sourcePath}=context.window.StudyCards;
const fields=cards=>JSON.stringify(cards.map(card=>[card.key,card.fields.map(f=>[f.label,f.kind,f.value,f.markers?.map(m=>[m.marker,m.value])])]));
function format(source,subject){
 const starts=new Set();
 const before=scan(source,subject,{onBankItem:({start})=>starts.add(start)});
 let result=source;
 for(const start of [...starts].sort((a,b)=>b-a)){
   if(!source.slice(source.lastIndexOf('\n',start-1)+1,start).trim())continue;
   let split=start;while(split>0&&/[ \t]/.test(source[split-1]))split--;
   result=result.slice(0,split)+'\n '+result.slice(start);
 }
 assert.equal(fields(scan(result,subject)),fields(before),subject+': formatting changed a field');
 return result;
}
if(require.main===module){
 for(const subject of Object.keys(banks)){
   const index=path.join(__dirname,'..',subject,'index.html'),f=path.join(__dirname,'..',sourcePath(subject,fs.readFileSync(index,'utf8'))),original=fs.readFileSync(f,'utf8'),next=format(original,subject);
   if(original!==next){if(!process.argv.includes('--check'))fs.writeFileSync(f,next);console.log(subject,': separated top-level records');if(process.argv.includes('--check'))process.exitCode=1;}
 }
}
module.exports=Object.freeze({format});
