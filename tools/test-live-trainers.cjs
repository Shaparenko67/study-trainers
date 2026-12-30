#!/usr/bin/env node
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const context={window:{},console};for(const file of ['shared/cards.js','shared/trainer-live-data.js'])vm.runInNewContext(fs.readFileSync(file,'utf8'),context);
const {StudyCards:cards,TrainerLiveData:live}=context.window;
function fixture(subject,select){
 const index=fs.readFileSync(subject+'/index.html','utf8'),source=fs.readFileSync(cards.sourcePath(subject,index),'utf8'),parsed=cards.scan(source,subject),base=live.inspect(source,subject);
 const field=parsed.flatMap(c=>c.fields).find(select);
 assert.ok(field,subject);
 return {source,parsed,base,field};
}
function prove(subject,select){
 const {source,parsed,base,field}=fixture(subject,select);
 const next=cards.patch(source,subject,parsed,new Map([[field,'Проверка '+field.value]]));
 const changed=live.inspect(next,subject);
 assert.equal(changed.shape,base.shape,subject+' structure');
 const edits=live.mapChanges(live.safeManifest(base.list),changed.list);
 assert.equal(edits.length,1,subject+' projected fields');assert.ok(edits[0][1].val.startsWith('Проверка '));return edits[0][1];
}
for(const subject of Object.keys(cards.banks)){
 const f=fixture(subject,f=>/^(Название|Вопрос|Определение|Задание)$/.test(f.label));
 assert.equal(live.mapChanges(live.safeManifest(f.base.list),f.base.list).length,0);
 prove(subject,f=>/^(Название|Вопрос|Определение|Задание)$/.test(f.label));
}
assert.ok(prove('matan',f=>f.markers?.length).markers.length);
assert.equal(prove('diffeq',f=>f.kind==='html').format,'html');
// The note in K19's statement must not overlap a second editable field.
{
 const {parsed,field}=fixture('diffeq',f=>f.label==='Формулировка · HTML'&&f.value.includes('Равносильное условие'));
 const card=parsed.find(c=>c.fields.includes(field));
 assert.equal(card.fields.filter(f=>f.label==='Сноски · HTML').length,1);
 assert.ok(card.fields.find(f=>f.label==='Сноски · HTML').value.includes('Теорема 16'));
 assert.equal(prove('diffeq',f=>f.label==='Формулировка · HTML'&&f.value.includes('Равносильное условие')).format,'html');
}

assert.equal(prove('diffeq',f=>f.value.includes('${')).format,'raw');
{
 const {source,base,field}=fixture('matan',f=>f.label==='Название');
 for(const bad of ['<img/src=x/onerror=alert(1)>','" onerror=alert(1)','javascript:alert(1)']){
  const next=source.slice(0,field.start)+JSON.stringify(field.value+bad)+source.slice(field.end);
  assert.throws(()=>live.mapChanges(live.safeManifest(base.list),live.inspect(next,'matan').list));
 }
 // Test a real non-editable code change in both inline and external layouts.
 const altered=source.replace(/\bconst\s+T\s*=/,'alert(1);$&');
 assert.notEqual(altered,source,'fixture must actually mutate the source');
 assert.notEqual(live.inspect(altered,'matan').shape,base.shape);
}
console.log('Live trainer projection: seven banks, proof notes, HTML, raw templates, incompatible code and unsafe markup verified.');
