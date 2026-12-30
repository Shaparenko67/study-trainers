// Reads and patches the card data of every trainer. Used by shared/editor.html; tools/cards.py is its Python twin.
(() => {
'use strict';

const banks={
 matan:'T P PROOF_IDEAS ANSWER_CHECKLIST',diffeq:'P S X',mots:'rows optimizationMethods',
 java:'Q JAVA_BASICS QUIZ COURSE_QUIZ',electrical:'BANK REF',scilab:'TH TK CHEAT CODE',glossary:'ITEMS'
};
const names={refs:'Источник',extra:'Дополнение',deps:'Что нужно знать',t:'Название',s:'Формулировка',p:'Доказательство',q:'Задание',cond:'Условие',steps:'Решение',title:'Название',source:'Источник',short:'Кратко',prompt:'Вопрос',options:'Ответы',body:'Пояснение',notes:'Сноски',plan:'План',a:'Ответ',desc:'Описание',hint:'Подсказка',answer:'Ответ',proof:'Доказательство',label:'Текст',ref:'Определение',ru:'Перевод'};
// Only the subject's own fixed filenames are valid (never arbitrary paths).
// The migration marker is read once from the HTML head, not card text or scripts.
function sourcePath(subject,index){
 if(!Object.hasOwn(banks,subject)||typeof index!=='string')throw Error('Неизвестный источник карточек.');
 const head=index.match(/<head\b[^>]*>([\s\S]*?)<\/head\s*>/i)?.[1]||'';
 const markup=head.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>|<!--[\s\S]*?-->/gi,'');
 const markers=[];
 for(const m of markup.matchAll(/<meta\b[^>]*>/gi)){
  const attrs=Object.fromEntries([...m[0].matchAll(/\b([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map(a=>[a[1].toLowerCase(),a[2]??a[3]]));
  if(attrs.name==='trainer-card-source')markers.push(attrs.content);
 }
 if(!markers.length)return subject+'/index.html';
 if(markers.length!==1||markers[0]!=='bank.js')throw Error('Некорректный источник карточек.');
 return subject+'/bank.js';
}
// DU keeps its existing HTML proof cards inside one deliberately restricted
// String.raw declaration in bank.js. The scanner can retain the legacy HTML
// field semantics and byte offsets without evaluating the template.
const duTheoryOpen='const DU_THEORY_HTML=String.raw`';
const duTheoryClose='`;\n// End DU theory HTML.';
function diffeqTheoryBlock(source){
 const declarations=[...source.matchAll(/^[ \t]*const\s+DU_THEORY_HTML\s*=/gm)];
 if(!declarations.length)return null;
 const declStart=declarations[0].index,start=declStart+duTheoryOpen.length;
 const end=source.indexOf(duTheoryClose,start);
 const html=source.slice(start,end);
 if(declarations.length!==1||!source.startsWith(duTheoryOpen,declStart)||end<start||
    !html.startsWith('<article class="q"')||!html.endsWith('</article>')||
    /`|\$\{|\r|<\/script\b/i.test(html))throw Error('Некорректный шаблон теории ДУ.');
 return {declStart,start,end,declEnd:end+duTheoryClose.length,html};
}
function duTheoryText(value){
 if(/`|\$\{|\r|<\/script\b/i.test(value))throw Error('Не изменяйте границы шаблона теории.');
 return value;
}
function scan(source,subject,{onBankItem,onArticle}={}){
 const cards=new Map();
 function add(key,label,start,end,value,encode,kind='text'){
  if(!cards.has(key))cards.set(key,{key,fields:[]});
  cards.get(key).fields.push({label,start,end,value,encode,kind});
 }
 // Read literal data only. Never execute a trainer or an interpolated expression.
 const encodeJSON=v=>JSON.stringify(v).replace(/</g,'\\u003c');
 const quoted=/^"(?:\\.|[^"\\])*"/s;
 for(const bank of banks[subject].split(' ')){
  const found=new RegExp('(?:\\bconst\\s+|,)\\s*'+bank+'\\s*=\\s*(?=[\\[{])').exec(source);
  if(!found)continue;
  let pos=found.index+found[0].length;
  const skip=()=>{while(pos<source.length){
   if(/\s/.test(source[pos]))pos++;
   else if(source.startsWith('//',pos))pos=source.indexOf('\n',pos)+1||source.length;
   else if(source.startsWith('/*',pos)){const stop=source.indexOf('*/',pos+2);if(stop<0)throw Error(bank);pos=stop+2}
   else break;
  }};
  function read(path,fields){
   skip();
   let ch=source[pos];
   if(ch==='['||ch==='{'){
    const obj=ch==='{',close=obj?'}':']';pos++;skip();
    let idx=0;
    while(pos<source.length&&source[pos]!==close){
     const memberStart=pos;
     let prop=idx++;
     if(obj){
      const m=/^(?:"([^"]+)"|'([^']+)'|([\w$]+))\s*:/.exec(source.slice(pos));
      if(!m)throw Error(bank+' key '+pos);
      prop=m[1]||m[2]||m[3];pos+=m[0].length;
     }
     let list=path.length?fields:[];
     read([...path,prop],list);
     if(!path.length){
      onBankItem?.({bank,start:memberStart,end:pos});
      let id=list.find(f=>f.path.length===1&&['id','n'].includes(f.path[0]))?.value;
      if(bank==='rows')id=list[0]?.value;
      const key=bank==='T'?'№'+id:bank==='PROOF_IDEAS'||bank==='ANSWER_CHECKLIST'?'№'+prop:
       bank==='optimizationMethods'?'Метод '+prop:bank==='CODE'?prop:id&&!['QUIZ','COURSE_QUIZ'].includes(bank)?String(id):bank+' '+(id||(+prop+1));
      for(const f of list){
       const first=f.path[0];
       if(!f.encode||['id','n','g','group','tr','type','img','image','url','key','kind'].includes(first)||bank==='rows'&&first===0)continue;
       if(bank==='T'&&id==='1'&&first==='s')continue;
       if(['PROOF_IDEAS','ANSWER_CHECKLIST'].includes(bank)&&!cards.has(key))continue;
       const prefix={PROOF_IDEAS:'Идея доказательства',ANSWER_CHECKLIST:'Самопроверка',CODE:'Код'}[bank];
       let label=f.path.map((x,i)=>i===0&&bank==='rows'?(['','',key.startsWith('З')?'Условие':'Вопрос','Подсказка','Ответ','Название','Учебник','Тема'][x]||'Часть '+x):names[x]||(typeof x==='number'?String(x+1):x)).join(' · ');
       add(key,[prefix,label].filter(Boolean).join(' · '),f.start,f.end,f.value,f.encode);
       if(bank==='T'&&first==='p'){
        const proof=cards.get(key).fields.at(-1);
        proof.markers=list.filter(t=>t.path[0]==='notes'&&['at','alsoAt'].includes(t.path[2])&&/^\d+$/.test(t.value))
         .map(t=>({...t,marker:'⟦'+(t.path[1]+1)+'⟧'})).sort((a,b)=>+b.value-+a.value);
        for(const m of proof.markers){
         const pos=+m.value;
         proof.value=proof.value.slice(0,pos)+m.marker+proof.value.slice(pos);
        }
       }
      }
     }
     skip();if(source[pos]===','){pos++;skip()}else if(source[pos]!==close)throw Error(bank+' separator '+pos);
    }
    pos++;return;
   }
   const start=pos;
   if(source.startsWith('R`',pos)){pos++;ch='`'}
   if(['"',"'","`"].includes(ch)){
    pos++;let depth=0;
    while(pos<source.length){
     if(source[pos]==='\\'){pos+=2;continue}
     if(ch==='`'&&source.startsWith('$'+'{',pos)){depth++;pos+=2;continue}
     if(depth&&source[pos]==='}')depth--;
     if(!depth&&source[pos]===ch)break;
     pos++;
    }
    if(pos>=source.length)throw Error(bank+' string');
    const raw=source.slice(start,++pos);
    let value,encode=encodeJSON;
    if(ch==='"')value=JSON.parse(raw);
    if(ch==="'")value=JSON.parse('"'+raw.slice(1,-1).replace(/\\'/g,"'").replace(/"/g,'\\"')+'"');
    if(ch==='`'){
     value=raw.slice(raw.indexOf(ch)+1,-1);
     const literals=v=>v.split(/(\$\{(?:[^{}]|\{[^{}]*\})*\})/g);
     const parts=literals(value);
     encode=v=>{
      const next=literals(v);
      if(next.length!==parts.length||next.some((s,i)=>i%2?s!==parts[i]:/`|\$\{|\\$|<\/script/i.test(s)))throw Error('Сохраните вставки шаблона и обратные кавычки без изменений.');
      return raw.slice(0,raw.indexOf(ch)+1)+v+ch;
     };
    }
    fields.push({path:path.slice(1),value,start,end:pos,encode});return;
   }
   const atom=/^[^,\]}]+/.exec(source.slice(pos));
   if(!atom)throw Error(bank+' value '+pos);
   pos+=atom[0].length;fields.push({path:path.slice(1),start,end:pos,value:atom[0].trim()});
  }
  try{read([],[])}catch(e){console.warn(e.message);throw Error("Не удалось прочитать раздел "+bank+". Запись остановлена.")}
 }
 if(subject==='matan'){
  const marker='t.n===1?',i=source.indexOf(marker+'"')+marker.length;
  const str=source.slice(i).match(quoted)?.[0];
  if(str)add('№1','Формулировка · HTML',i,i+str.length,JSON.parse(str),encodeJSON,'html');
 }
 if(subject==='diffeq'){
 const block=diffeqTheoryBlock(source),theory=block?.html??source,offset=block?.start??0;
 const encode=block?duTheoryText:v=>v;
 for(const m of theory.matchAll(/<article class="q"[^>]*\bid="q(k?)(\d+)"[^>]*>[\s\S]*?<\/article>/g)){
  const key=(m[1]?'К':'СДО ')+m[2],html=m[0],base=offset+m.index;
  onArticle?.({bank:'DU_THEORY_HTML',start:base,end:base+html.length});
  const title=/<h4[^>]*>([\s\S]*?)<\/h4>/.exec(html);
  if(title){
   const start=base+title.index+title[0].indexOf('>')+1;
   add(key,'Название',start,start+title[1].length,title[1],encode,'title');
   const attr=/ data-name="([^"]*)"/.exec(html.split('>')[0]);
   if(attr)cards.get(key).fields[0].attr=[base+attr.index+12,attr[1].length];
  }
  const segments=[...html.matchAll(/<div class="(f|proof-idea|pf|proof-note-bank)"[^>]*>/g)];
  const labels={f:'Формулировка','proof-idea':'Идея доказательства',pf:'Доказательство','proof-note-bank':'Сноски'};
  function block(label,a,b){if(b>a)add(key,label+' · HTML',base+a,base+b,html.slice(a,b),encode,'html')}
  if(!segments.length)block('Ответ',html.indexOf('</summary>')+10,html.indexOf('</details>'));
  for(const seg of segments){
   const a=seg.index+seg[0].length;let depth=1;
   for(const tag of html.slice(a).matchAll(/<\/?div\b[^>]*>/g)){
    depth+=tag[0][1]==='/'?-1:1;
    if(!depth){block(labels[seg[1]],a,a+tag.index);break}
   }
  }
 }
 }
 return [...cards.values()].map(c=>({...c,title:c.fields.find(f=>/^(Название|Вопрос|Условие|Задание|Кратко|Формулировка|1)$/.test(f.label))?.value||c.fields[0].value}));
}

const TAG=/<\/?[A-Za-z][\w-]*(?:\s+[^<>]*?)?\/?>/g;
// Tags keep their order, so people see them without attributes and full() puts the attributes back.
const short=v=>v.replace(TAG,tag=>tag.replace(/\s[\s\S]*?(\/?>)$/,'$1'));
function full(field,text){
 const was=field.value.match(TAG)||[];let i=0;
 return text.replace(TAG,tag=>{const old=was[i++];return old!==undefined&&short(old)===tag?old:tag});
}
// What stops this value from being saved; '' when it is fine. tools/cards.py makes the same checks.
function problem(field,value){
 const tags=v=>v.match(TAG)||[];
 const dollars=v=>(v.match(/(?<!\\)\$/g)||[]).length%2;
 if(!value.trim()&&field.value.trim())return 'Поле пустое.';
 if(/<\/?script\b/i.test(value))return 'Тег script здесь запрещён.';
 const was=tags(field.value),now=tags(value);
 for(let i=0;i<Math.max(was.length,now.length);i++)if(was[i]!==now[i]){
  if(was[i]&&now.length<=was.length)return 'Верните служебный тег '+short(was[i])+' на место.';
  return 'Уберите лишний тег '+short(now[i])+'.';
 }
 if(dollars(value)!==dollars(field.value))return 'Не хватает знака $: у каждой формулы он стоит в начале и в конце.';
 for(const {marker} of field.markers||[]){
  const need=field.markers.filter(m=>m.marker===marker).length,have=value.split(marker).length-1;
  if(have!==need)return (have<need?'Верните метку сноски ':'Уберите лишнюю метку сноски ')+marker+'.';
 }
 return '';
}

function patch(source,subject,cards,edits){
 const replacements=[];
 for(const [field,value] of edits){
  const wrong=problem(field,value);
  if(wrong)throw Error('Поле «'+field.label+'». '+wrong);
  if(field.attr){
   const [start,len]=field.attr;
   replacements.push([start,start+len,value.replace(/<[^>]*>/g,'').replaceAll('"','&quot;')]);
  }
  let clean=value;
  if(field.markers?.length){
   const markers=[...field.markers].reverse();let removed=0;
   clean=value.replace(/⟦\d+⟧/g,(marker,at)=>{
    const i=markers.findIndex(m=>m.marker===marker);
    if(i<0)throw Error('Лишняя метка сноски '+marker);
    const m=markers.splice(i,1)[0];
    replacements.push([m.start,m.end,String(at-removed)]);removed+=marker.length;return '';
   });
   if(markers.length)throw Error('Верните метку сноски '+markers[0].marker+' в текст.');
  }
  replacements.push([field.start,field.end,field.encode(clean)]);
 }
 let next=source,limit=source.length;
 for(const [start,end,v] of replacements.sort((a,b)=>b[0]-a[0])){
  if(end>limit||start<0)throw Error('Пересечение полей. Сохраните изменения отдельно.');
  next=next.slice(0,start)+v+next.slice(end);limit=start;
 }
 const result=scan(next,subject);
 if(result.length!==cards.length||cards.some((c,i)=>c.key!==result[i].key||c.fields.length!==result[i].fields.length||
   c.fields.some((f,j)=>(edits.get(f)??f.value)!==result[i].fields[j].value)))throw Error('Структура карточек изменилась. Запись отменена.');
 return next;
}

window.StudyCards=Object.freeze({banks,sourcePath,diffeqTheoryBlock,scan,patch,problem,short,full});
})();
