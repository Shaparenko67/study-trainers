/* When a card comes back and what to study today. Pure functions: no DOM, no storage. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerSchedule=api;
})(typeof window==='object'?window:null,function(){
  'use strict';
  const DAY=86400000,RETRY=15*60000;
  const STEPS=Object.freeze([1,3,7,14,30]); // days after the first, second… success in a row
  const NIGHT=4; // a study day ends at 04:00, so an evening that runs past midnight is one day
  const NEW_PER_REPEAT=2,STEADY=3; // two new cards for a repeat; three successes in a row make a card steady
  const dayOf=time=>{const d=new Date(time);d.setHours(d.getHours()-NIGHT);return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/DAY};
  const startOf=day=>{const d=new Date(day*DAY);return new Date(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate(),NIGHT).getTime()};
  const examDay=date=>{const day=Date.parse(date+'T00:00Z')/DAY;return Number.isFinite(day)?day:Infinity};
  // attempts: [{time,grade}], grade 2 is an unaided success. A success counts only when the card was due,
  // so a day adds at most one. A repeat that would fall on the exam or later moves to the eve.
  function card(attempts,{exam,now=Date.now()}={}){
    const eve=examDay(exam)-1;let streak=0,due=0,last=null;
    for(const attempt of [...attempts].sort((a,b)=>a.time-b.time)){
      last=attempt;
      if(attempt.grade<2){streak=0;due=attempt.time+RETRY;continue}
      if(streak&&attempt.time<due)continue;
      const day=dayOf(attempt.time),next=day+STEPS[Math.min(streak++,STEPS.length-1)];
      due=startOf(day<eve?Math.min(next,eve):next);
    }
    return {last,streak,level:!last?0:last.grade<2?last.grade:Math.min(5,streak+1),due,ready:!last||due<=now};
  }
  const cost=dimension=>({problem:12,proof:8})[dimension]??4; // minutes
  // cards: [{kind,topic,cost,attempts}] in the order of the course, cost in minutes. Failed cards come first, then
  // new ones and repeats, then steady ones; on the eve new cards come last. A new card is taken from the kind and
  // the topic with the fewest started cards. Returns today's queue, days left and the minutes a day needed to see every card once.
  function plan(cards,{exam,minutes,now=Date.now()}={}){
    const today=dayOf(now),left=examDay(exam)-today,sum=list=>list.reduce((total,c)=>total+c.cost,0);
    const all=cards.map(c=>({...c,...card(c.attempts,{exam,now})})),fresh=all.filter(c=>!c.last),begun=all.filter(c=>c.last);
    const spent=all.reduce((total,c)=>total+c.cost*c.attempts.filter(a=>dayOf(a.time)===today).length,0);
    const ready=begun.filter(c=>c.ready).sort((a,b)=>a.due-b.due);
    const failed=ready.filter(c=>c.last.grade===0),steady=ready.filter(c=>c.streak>=STEADY),weak=ready.filter(c=>c.last.grade>0&&c.streak<STEADY);
    const queue=[];let budget=minutes-spent,repeats=begun.reduce((n,c)=>n+new Set(c.attempts.map(a=>dayOf(a.time))).size-1,0);
    const take=(list,choose)=>{
      const fit=list.filter(c=>c.cost<=budget&&!queue.includes(c));if(!fit.length)return false;
      const next=choose(fit);queue.push(next);budget-=next.cost;return true;
    };
    const repeat=list=>take(list,fit=>fit.find(c=>c.topic!==queue.at(-1)?.topic)||fit[0])&&++repeats;
    const startNew=()=>take(fresh,fit=>['kind','topic'].reduce((rest,field)=>{
      const started=rest.map(c=>begun.filter(x=>x[field]===c[field]).length),least=Math.min(...started);
      return rest.filter((c,i)=>started[i]===least);
    },fit)[0])&&begun.push(queue.at(-1));
    while(repeat(failed));
    if(left===0||left===1){while(repeat(weak));while(repeat(steady));while(startNew());}
    else{
      while(begun.length>=NEW_PER_REPEAT*(repeats+1)?repeat(weak)||startNew():startNew()||repeat(weak));
      while(repeat(steady));
    }
    return {queue,all,spent,left,pace:left>0&&Number.isFinite(left)?Math.ceil(sum(fresh)/left):0};
  }
  function when({last,due},now=Date.now()){
    if(due<=now)return 'пора повторить';
    return 'повтор '+(last.grade<2?'в '+new Date(due).toLocaleTimeString('ru-RU',{hour:'2-digit',minute:'2-digit'}):new Date(due).toLocaleDateString('ru-RU',{day:'numeric',month:'long'}));
  }
  const summary=({left,spent,pace},minutes)=>[left>0&&Number.isFinite(left)&&`До экзамена: ${left} дн.`,left<=0&&'Дата экзамена наступила или прошла.',
    `Сегодня сделано ${spent} из ${minutes} мин.`,pace&&`Чтобы пройти все карточки хотя бы раз, нужно около ${pace} мин в день.`].filter(Boolean).join(' ');
  return Object.freeze({card,plan,cost,when,summary});
});
