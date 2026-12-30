#!/usr/bin/env node
/* Reject incomplete or structurally changed card banks at source-path migration.
 * Run for PR base/head or previous main/head. Existing content edits with no
 * path change are not restricted by this migration gate.
 */
'use strict';
const fs=require('node:fs'),vm=require('node:vm'),cp=require('node:child_process'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),context={window:{},console};
for(const name of ['cards','trainer-live-data'])vm.runInNewContext(fs.readFileSync(path.join(root,'shared',name+'.js'),'utf8'),context);
const {StudyCards,TrainerLiveData}=context.window;
function manifest(source,subject){
 const list=TrainerLiveData.inspect(source,subject).list;
 return list.map(f=>[f.key,f.label,f.kind,f.format,f.value,f.val,f.markers?.map(m=>[m.marker,m.value]),f.attr?.value]);
}
function bankRecords(source,subject){
 const records=[];
 const capture=({bank,start,end})=>records.push([bank,source.slice(start,end)]);
 StudyCards.scan(source,subject,{onBankItem:capture,onArticle:capture});
 return records;
}
function verifyMigration(subject,oldSource,newSource){
 const before=manifest(oldSource,subject),after=manifest(newSource,subject);
 assert.ok(before.length,subject+': previous bank is empty');
 assert.equal(JSON.stringify(after),JSON.stringify(before),subject+': migration changes card fields or drops content; split the migration from content changes');
 // Editable fields omit IDs, booleans, numeric results, images, routing and
 // eligibility flags. Compare the complete literal records (including those
 // metadata atoms) byte-for-byte, allowing only outer formatting/separators.
 assert.equal(JSON.stringify(bankRecords(newSource,subject)),JSON.stringify(bankRecords(oldSource,subject)),
  subject+': migration changes bank literal records or metadata; copy records exactly');
}
function gitSource(rev,file){
 return cp.execFileSync('git',['show',rev+':'+file],{cwd:root,encoding:'utf8',maxBuffer:5e6});
}
function check(base,head){
 if(!/^[a-f0-9]{40}$/i.test(base)||! /^[a-f0-9]{40}$/i.test(head))throw Error('Two exact commit SHAs required');
 for(const subject of Object.keys(StudyCards.banks)){
  const index=subject+'/index.html',before=gitSource(base,index),after=gitSource(head,index);
  const a=StudyCards.sourcePath(subject,before),b=StudyCards.sourcePath(subject,after);
  if(a===b)continue;
  verifyMigration(subject,gitSource(base,a),gitSource(head,b));
  console.log(subject+': source migration preserves every editable field');
 }
}
if(require.main===module)check(...process.argv.slice(2));
module.exports=Object.freeze({manifest,bankRecords,verifyMigration,check});
