// Syntax colours and the preview of card text. Used by shared/editor.html and tools/cards-preview.html.
(() => {
'use strict';
const TOKEN=/(\$\$[\s\S]*?\$\$|\$(?:\\.|\$\{(?:[^{}]|\{[^{}]*\})*\}|[^$\\])+\$)|(<\/?[A-Za-z][\w-]*(?:\s+[^<>]*?)?\/?>)|(⟦\d+⟧)|(&(?:[a-z]+|#\d+);)|(`[^`\n]+`)/g;
const KIND=['math','tag','note','entity','code'];
const BLOCK=/^<\/?(?:p|div|li|ol|ul|h\d|br|table|tr|td|th|article|section|figure|details|summary)\b/i;
const INLINE={b:'b',strong:'b',i:'i',em:'i',sup:'sup',sub:'sub',code:'code'};

function tokens(text){
 const out=[];let last=0;
 for(const m of text.matchAll(TOKEN)){
  if(m.index>last)out.push({kind:'text',at:last,text:text.slice(last,m.index)});
  out.push({kind:KIND[m.slice(1).findIndex(x=>x!==undefined)],at:m.index,text:m[0]});
  last=m.index+m[0].length;
 }
 if(last<text.length)out.push({kind:'text',at:last,text:text.slice(last)});
 return out;
}
const unescape=text=>text.replace(/&(?:[a-z]+|#\d+);/g,e=>new DOMParser().parseFromString(e,'text/html').body.textContent);
// The matrix helper of diffeq/index.html: ${pm('1&0','0&1')}.
const matrix=text=>text.replace(/\$\{pm\(((?:R`[^`]*`|'(?:\\.|[^'\\])*'|[,\s])*)\)\}/g,(all,args)=>'\\begin{pmatrix}'+
 [...args.matchAll(/R`([^`]*)`|'((?:\\.|[^'\\])*)'/g)].map(m=>m[1]??m[2].replace(/\\(.)/g,'$1')).join('\\\\')+'\\end{pmatrix}');
function span(kind,text){const el=document.createElement('span');el.className='tk-'+kind;el.textContent=text;return el}

// The same characters as in the text, so that the coloured layer lies exactly under the textarea.
function highlight(box,text,plain){
 const nodes=[];
 for(const t of plain?[{kind:'text',text}]:tokens(text)){
  if(t.kind==='text')nodes.push(document.createTextNode(t.text));
  else if(t.kind!=='math')nodes.push(span(t.kind,t.text));
  else{
   const el=document.createElement('span');el.className='tk-math';
   for(const part of t.text.split(/(\\(?:[A-Za-z]+|.)|[{}^_&]|\$+)/)){
    if(!part)continue;
    el.append(/^\\[A-Za-z]/.test(part)?span('command',part):/^(?:[{}^_&]|\$+)$/.test(part)?span('mark',part):part);
   }
   nodes.push(el);
  }
 }
 nodes.push(document.createTextNode('\n'));
 box.replaceChildren(...nodes);
}

// Text and formulas without the card's own layout. Every sentence, formula and code line is a span that
// remembers its place in the source: most cards are one long paragraph.
function piece(el,shown,at,length){el.textContent=shown;el.dataset.at=at;el.dataset.end=at+length;return el}
function preview(box,text,{plain=false,onError}={}){
 box.replaceChildren();
 if(plain){
  const pre=document.createElement('pre');let at=0;
  for(const line of text.split(/(?<=\n)/)){pre.append(piece(document.createElement('span'),line,at,line.trimEnd().length));at+=line.length}
  box.append(pre);return;
 }
 let block=null,stack=[],type='';
 const close=()=>{if(block&&!block.textContent.trim())block.remove();block=null;stack=[]};
 const put=node=>{
  if(!block){block=document.createElement('div');block.className='chunk'+(type?' chunk-'+type:'');box.append(block)}
  (stack.at(-1)||block).append(node);
 };
 for(const t of tokens(text)){
  if(t.kind==='tag'){
   const name=/^<\/?([\w-]+)/.exec(t.text)[1].toLowerCase(),end=t.text[1]==='/';
   if(BLOCK.test(t.text)){close();type=end?'':name==='li'?'li':/^h\d$/.test(name)?'h':type==='li'&&name==='br'?'li':'' }
   else if(INLINE[name]){
    if(!end){const el=document.createElement(INLINE[name]);put(el);stack.push(el)}
    else if(stack.at(-1)?.localName===INLINE[name])stack.pop();
   }
  }else if(t.kind==='code')put(piece(document.createElement('code'),t.text.slice(1,-1),t.at,t.text.length));
  else if(t.kind==='note'){const el=piece(document.createElement('sup'),t.text.slice(1,-1),t.at,t.text.length);el.className='tk-note';put(el)}
  else if(t.kind==='text'){
   let at=t.at;
   for(const part of t.text.split(/(\n\s*\n)|(?<=[.!?;:]\s+)(?=\S)/)){
    if(part===undefined)continue;
    if(/^\n\s*\n$/.test(part))close();
    else if(part){
     const lead=part.length-part.trimStart().length,words=part.trim();
     put(words?piece(document.createElement('span'),part,at+lead,words.length):document.createTextNode(part));
    }
    at+=part.length;
   }
  }else put(piece(document.createElement('span'),unescape(t.kind==='math'?matrix(t.text):t.text),t.at,t.text.length));
 }
 close();
 renderMathInElement(box,{trust:false,maxExpand:500,maxSize:30,delimiters:[{left:'$$',right:'$$',display:true},{left:'$',right:'$',display:false}],errorCallback:onError||(()=>{})});
}
window.CardText=Object.freeze({highlight,preview});
})();
