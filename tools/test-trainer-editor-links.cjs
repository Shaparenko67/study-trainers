const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const script = fs.readFileSync('shared/editor-links.js', 'utf8');
function page(subject, heading, title) {
 const links=[], panel={querySelector:()=>null,append:(...args)=>links.push(...args.filter(a=>typeof a==='object'))};
 const card={children:[{}],querySelector:(selector)=>{
  if(selector==='.tag')return {textContent:heading}; if(selector.includes('#question'))return {textContent:title}; return {textContent:heading};
 },prepend:a=>links.push(a)};
 // No data-edit-card on the card until attach creates it.
 const query=card.querySelector; card.querySelector=s=>s==='[data-edit-card]'?null:query(s);
 const document={readyState:'complete',body:{},querySelector:()=>panel,querySelectorAll:()=>[card],createElement:()=>({dataset:{},style:{},addEventListener(){}})};
 const ctx={document,window:{},location:{pathname:'/study-trainers/session/'+subject+'/'},MutationObserver:class{observe(){}},requestAnimationFrame:()=>{}};
 vm.runInNewContext(script,ctx);
 return links;
}
let links=page('matan','Ф31','Коэффициенты Фурье');
assert.equal(links[0].href,'study-cards://matan/pick/0');
assert.equal(links[1].href,'../shared/editor.html?subject=matan');
assert.equal(links[1].target,'_blank');
assert.equal(links[2].href,'study-cards://matan/'+encodeURIComponent('№31')+'/1');
assert.equal(links[2].target,undefined);
links=page('electrical','Расчёт','Метод двух узлов');
assert.equal(links[2].href,'study-cards://electrical/title/'+encodeURIComponent('Метод двух узлов'));
console.log('Native links and web fallback: ok');
