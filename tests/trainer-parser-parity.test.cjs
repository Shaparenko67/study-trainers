const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),cp=require('node:child_process');
const root=path.resolve(__dirname,'..');
const ctx={window:{},console};
vm.runInNewContext(fs.readFileSync(path.join(root,'shared/cards.js'),'utf8'),ctx);
const parser=ctx.window.StudyCards;
const python=String.raw`
import json,sys
sys.dont_write_bytecode=True
sys.path.insert(0,"tools")
import cards
def manifest(cs):
 return [[c.key,cards.from_units(c.title),[[f.label,cards.from_units(f.value),f.start,f.end,[f.attr[0],f.attr[1]-f.attr[0]] if f.attr else None,[[m["marker"],m["start"],m["end"],int(m["value"])] for m in f.markers]] for f in c.fields]] for c in cs]
inputs=json.load(sys.stdin)
out=[]
for x in inputs:
 source=cards.to_units(x["source"])
 parsed=cards.scan(source,x["subject"])
 field=parsed[x["card"]].fields[x["field"]]
 new=cards.to_units(x["edit"])
 replaced=cards.patch(source,x["subject"],parsed,{field:new})
 out.append({"path":cards.card_source_path(x["subject"],x["index"]),"manifest":manifest(parsed),"patched":cards.from_units(replaced),"after":manifest(cards.scan(replaced,x["subject"]))})
print(json.dumps(out,ensure_ascii=True))
`;
function manifest(cards){
 return cards.map(c=>[c.key,c.title,c.fields.map(f=>[f.label,f.value,f.start,f.end,f.attr??null,(f.markers??[]).map(m=>[m.marker,m.start,m.end,Number(m.value)])])]);
}
test('JS and Python scan, source resolution and patch agree over every real card bank and a shared Unicode fixture',()=>{
 const subjects=Object.keys(parser.banks);
 const fixtures=subjects.map(subject=>{
  const index=fs.readFileSync(path.join(root,subject,'index.html'),'utf8');
  return {subject,index,source:fs.readFileSync(path.join(root,parser.sourcePath(subject,index)),'utf8')};
 });
 // Explicit surrogate-pair offset regression plus template and script marker.
 const fixture='const T=[{"n":1,"t":"🧪 Заголовок","s":"Условие","p":"Пример"}];';
 fixtures.push({subject:'matan',index:'<head><meta name="trainer-card-source" content="bank.js"></head>',source:fixture});
 const expected=fixtures.map(x=>{
  const cards=parser.scan(x.source,x.subject);assert.ok(cards.length,x.subject);
  const c=cards.findIndex(c=>c.fields.some(f=>f.label==='Название'&&f.value&&!f.markers?.length));
  x.card=c>=0?c:0;
  const fields=cards[x.card].fields;
  const i=fields.findIndex(f=>f.label==='Название'&&f.value&&!f.markers?.length);
  x.field=i>=0?i:0;
  const f=fields[x.field];x.edit=f.value+' — контроль';
  const patched=parser.patch(x.source,x.subject,cards,new Map([[f,x.edit]]));
  return {path:parser.sourcePath(x.subject,x.index),manifest:manifest(cards),patched,after:manifest(parser.scan(patched,x.subject))};
 });
 const response=JSON.parse(cp.execFileSync('python3',['-c',python],{cwd:root,input:JSON.stringify(fixtures),encoding:'utf8',maxBuffer:32*1024*1024}));
 for(let i=0;i<fixtures.length;i++){
  assert.equal(response[i].path,expected[i].path,fixtures[i].subject+' source');
  const actual=response[i].manifest,want=JSON.parse(JSON.stringify(expected[i].manifest));
  assert.equal(actual.length,want.length,fixtures[i].subject+' card count');
  for(let j=0;j<want.length;j++)assert.deepEqual(actual[j],want[j],fixtures[i].subject+' '+want[j][0]);
  assert.equal(response[i].patched,expected[i].patched,fixtures[i].subject+' byte-identical patch');
  assert.deepEqual(response[i].after,JSON.parse(JSON.stringify(expected[i].after)),fixtures[i].subject+' patched manifest');
 }
});
