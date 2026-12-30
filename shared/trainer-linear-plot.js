/* Shared rendering for bounded, nondegenerate, two-dimensional linear programs.
   Constraints are numeric triples [a,b,c] meaning a*x+b*y <= c. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerLinearPlot=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  const EPS=1e-8;
  const finiteRow=(row,length)=>Array.isArray(row)&&row.length===length&&row.every(Number.isFinite);
  const close=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])<=EPS;
  const value=(row,p)=>row[0]*p[0]+row[1]*p[1];
  function intersection(a,b){
    const d=a[0]*b[1]-a[1]*b[0];
    if(Math.abs(d)<EPS)return null;
    const p=[(a[2]*b[1]-a[1]*b[2])/d,(a[0]*b[2]-a[2]*b[0])/d];
    return p.every(Number.isFinite)?p.map(v=>v===0?0:v):null;
  }
  function pairs(rows,accept){
    const points=[];
    for(let i=0;i<rows.length;i++)for(let j=i+1;j<rows.length;j++){
      const p=intersection(rows[i],rows[j]);
      if(p&&accept(p)&&!points.some(q=>close(p,q)))points.push(p);
    }
    return points;
  }
  // Parse only the simple bank format: F=ax+by\to\max/min and
  // comma-separated linear inequalities, including numeric double bounds.
  // Never infer coefficients from a solution or accept an unrecognised clause.
  function parseCondition(lines){
    if(!Array.isArray(lines)||lines.length<3||!lines.every(v=>typeof v==='string'))return null;
    const heading=lines[0].match(/^Реши задачу линейного программирования графически: найди (максимум|минимум) целевой функции\.$/);
    if(!heading||heading[0]!==lines[0])return null;
    const sense=heading[1]==='максимум'?'max':'min';
    const formulas=lines.slice(1).map(line=>{
      const match=line.match(/^\$(.+?)\$?$/);
      if(!match||match[1].includes('$'))return null;
      // Strip spaces around complete operators only; never join numeric/variable tokens.
      const formula=match[1].replace(/\\(?:qquad|quad)(?![A-Za-z])/g,' ').trim()
        .replace(/\s*(\\(?:leq|le)|≤|<=)\s*/g,'<=')
        .replace(/\s*(\\(?:geq|ge)|≥|>=)\s*/g,'>=')
        .replace(/\s*([,+-])\s*/g,'$1')
        .replace(/^F\s*=\s*/,'F=')
        .replace(/\s*\\to\s*\\(max|min)$/,(_,sense)=>'\\to\\'+sense);
      return /\s/.test(formula)?null:formula;
    });
    if(formulas.some(x=>x===null))return null;
    const number=/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/;
    const scalar=s=>number.test(s)&&Number.isFinite(Number(s))?Number(s):null;
    function linear(s){
      const parts=s.match(/[+-]?(?:\d+(?:\.\d+)?|\.\d+)?[xy]/g);
      if(!parts||parts.join('')!==s||parts.length>2)return null;
      const out=[0,0],seen=new Set();
      for(let i=0;i<parts.length;i++){
        const part=parts[i],v=part.slice(-1),coef=part.slice(0,-1);
        if(seen.has(v)||(i>0&&!/^[+-]/.test(coef)))return null;
        const n=coef===''||coef==='+'?1:coef==='-'?-1:scalar(coef);
        if(n===null)return null;
        seen.add(v);out[v==='x'?0:1]=n;
      }
      return out;
    }
    const target=formulas[0].match(/^F=(.+)\\to\\(max|min)$/);
    if(!target||target[2]!==sense)return null;
    const objective=linear(target[1]);
    if(!objective)return null;
    const constraints=[];
    for(const formula of formulas.slice(1)){
      const clauses=formula.replace(/\\(?:leq|le)|≤/g,'<=').replace(/\\(?:geq|ge)|≥/g,'>=').split(',');
      for(const clause of clauses){
        const p=clause.split(/(<=|>=)/);
        if(![3,5].includes(p.length))return null;
        if(p.length===5&&(scalar(p[0])===null||!linear(p[2])||scalar(p[4])===null))return null;
        for(let i=0;i<p.length-1;i+=2){
          const left=linear(p[i]),right=linear(p[i+2]),a=scalar(p[i]),b=scalar(p[i+2]);
          const row=left&&b!==null?[...left,b]:right&&a!==null?[-right[0],-right[1],-a]:null;
          if(!row)return null;
          constraints.push(p[i+1]==='>='?row.map(x=>-x):row);
        }
      }
    }
    return {constraints,objective,sense:target[2]};
  }
  function solve({constraints,objective,sense='max'}={}){
    if(!Array.isArray(constraints)||constraints.length<3||constraints.length>50||
      !constraints.every(row=>finiteRow(row,3)&&Math.hypot(...row.slice(0,2))>0)||
      !finiteRow(objective,2)||!['max','min'].includes(sense))return null;
    const rows=constraints.map(row=>{const n=Math.hypot(row[0],row[1]);return row.map(v=>v/n)});
    if(!rows.every(row=>finiteRow(row,3)))return null;
    // A bounded full-dimensional polygon has outward normals spanning the circle.
    const angles=rows.map(([a,b])=>Math.atan2(b,a)).sort((a,b)=>a-b);
    if(angles.some((a,i)=>((angles[i+1]??angles[0]+2*Math.PI)-a)>=Math.PI-EPS))return null;
    const vertices=pairs(rows,p=>rows.every(r=>value(r,p)<=r[2]+EPS));
    if(vertices.length<3)return null;
    const center=[0,1].map(i=>vertices.reduce((s,p)=>s+p[i],0)/vertices.length);
    vertices.sort((a,b)=>Math.atan2(a[1]-center[1],a[0]-center[0])-Math.atan2(b[1]-center[1],b[0]-center[0]));
    const area=vertices.reduce((s,p,i)=>{const q=vertices[(i+1)%vertices.length];return s+p[0]*q[1]-p[1]*q[0]},0)/2;
    if(!Number.isFinite(area)||area<=EPS)return null;
    const values=vertices.map(p=>value(objective,p));
    if(!values.every(Number.isFinite))return null;
    const optimum=(sense==='max'?Math.max:Math.min)(...values);
    return {vertices,center,optimum,optimal:vertices.filter((p,i)=>Math.abs(values[i]-optimum)<=EPS),rows};
  }
  function render(options){
    const result=solve(options);
    if(!result)return '';
    const {vertices,center,optimum,optimal,rows}=result;
    const fmt=n=>String(Number(n.toFixed(5)));
    const W=420,H=310,margin=44;
    const lo=[0,1].map(i=>Math.min(...vertices.map(p=>p[i])));
    const hi=[0,1].map(i=>Math.max(...vertices.map(p=>p[i])));
    const span=Math.max(hi[0]-lo[0],hi[1]-lo[1]);
    const scale=Math.min((W-2*margin)/(hi[0]-lo[0]+span*.3),(H-2*margin)/(hi[1]-lo[1]+span*.3));
    if(!Number.isFinite(scale)||scale<=0)return '';
    const xmin=(lo[0]+hi[0])/2-W/(2*scale),xmax=xmin+W/scale;
    const ymin=(lo[1]+hi[1])/2-H/(2*scale),ymax=ymin+H/scale;
    const x=v=>fmt((v-xmin)*scale),y=v=>fmt((ymax-v)*scale);
    const xy=p=>x(p[0])+','+y(p[1]);
    const box=[[-1,0,-xmin],[1,0,xmax],[0,-1,-ymin],[0,1,ymax]];
    const inside=p=>box.every(r=>value(r,p)<=r[2]+EPS);
    function segment(r,attrs){
      const ps=box.map(b=>intersection(r,b)).filter(p=>p&&inside(p));
      const p=ps[0],q=ps.find(t=>p&&!close(p,t));
      return p&&q?'<line x1="'+x(p[0])+'" y1="'+y(p[1])+'" x2="'+x(q[0])+'" y2="'+y(q[1])+'" '+attrs+'/>':'';
    }
    const ink='var(--ink,#282828)',soft='var(--soft,#888)',accent='var(--brick,#b35a45)',panel='var(--panel,#fff)';
    const optText=optimal.map(p=>'('+p.map(fmt).join('; ')+')').join(', ');
    const labels=vertices.map(p=>{
      const dx=p[0]>=center[0]?9:-9,dy=p[1]>=center[1]?-9:16;
      return '<text x="'+fmt(Number(x(p[0]))+dx)+'" y="'+fmt(Number(y(p[1]))+dy)+'" text-anchor="'+(dx>0?'start':'end')+'" fill="'+ink+'" paint-order="stroke" stroke="'+panel+'" stroke-width="3">('+p.map(fmt).join('; ')+')</text>';
    }).join('');
    return '<svg class="trainer-linear-plot" viewBox="0 0 '+W+' '+H+'" width="'+W+'" role="img" aria-label="Допустимая область, вершины и оптимум '+optText+', значение '+fmt(optimum)+'" style="display:block;max-width:100%;height:auto;margin:8px auto;font:15px system-ui">'+
      '<polygon points="'+vertices.map(xy).join(' ')+'" fill="'+accent+'" fill-opacity=".16" stroke="'+ink+'" stroke-width="1.8"/>'+
      rows.map(r=>segment(r,'stroke="'+soft+'" stroke-width=".9" opacity=".8"')).join('')+
      (xmin<=0&&0<=xmax?segment([1,0,0],'stroke="'+ink+'" stroke-width="1.2"')+'<text x="'+fmt(Number(x(0))+8)+'" y="16" fill="'+ink+'">y</text>':'')+
      (ymin<=0&&0<=ymax?segment([0,1,0],'stroke="'+ink+'" stroke-width="1.2"')+'<text x="'+(W-18)+'" y="'+fmt(Number(y(0))-8)+'" fill="'+ink+'">x</text>':'')+
      segment([...options.objective,optimum],'stroke="'+accent+'" stroke-width="2" stroke-dasharray="6 4"')+
      vertices.map(p=>'<circle cx="'+x(p[0])+'" cy="'+y(p[1])+'" r="'+(optimal.some(q=>close(p,q))?5:3)+'" fill="'+(optimal.some(q=>close(p,q))?accent:ink)+'"/>').join('')+
      labels+'</svg><p style="font-size:.9em">Закрашенная область — допустимые точки; пунктир — линия уровня в оптимуме, F = '+fmt(optimum)+'.</p>';
  }
  return Object.freeze({parseCondition,solve,render});
});
