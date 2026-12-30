/* Independent TrainerVariants timer module. Assembled by tools/build-trainer-variants.cjs. */
module.exports=function(root){
  'use strict';
  function createTimer({store,now=()=>root.performance.now(),durationMinutes=()=>60,onTick=()=>{}}){
    let run=null;
    const current=()=>store.view;
    const validDuration=n=>[45,60,90].includes(Number(n))?Number(n):60;
    const duration=a=>validDuration(a?.durationMinutes??(typeof durationMinutes==='function'?durationMinutes():durationMinutes))*60000;
    const saved=a=>Math.min(duration(a),Math.max(0,Number(a?.timerElapsedMs)||0));
    const elapsed=(a=current())=>a?Math.min(duration(a),Math.max(saved(a),run?.attempt===a?run.baseElapsed+Math.max(0,now()-run.since):0)):0;
    const remaining=(a=current())=>Math.max(0,duration(a)-elapsed(a));
    const active=a=>a&&!a.finishedAt&&store.state.active?.id===a.id;
    function status(a=current()){
      const running=run?.attempt===a,seconds=Math.ceil(remaining(a)/1000);
      if(a&&running&&!seconds){a.timerElapsedMs=duration(a);run=null;store.save()}
      if(!a)return {running:false,disabled:true,minutesDisabled:false,text:'',buttonText:'Запустить таймер',seconds:0};
      if(a.finishedAt)return {running:false,disabled:true,minutesDisabled:false,text:'Завершён',buttonText:'Запустить таймер',seconds};
      if(!a.timerStarted)return {running:false,disabled:false,minutesDisabled:false,text:'Таймер не запущен',buttonText:'Запустить таймер',seconds};
      if(!seconds)return {running:false,disabled:true,minutesDisabled:false,text:'0:00 — время вышло',buttonText:'Время вышло',seconds};
      return {running,disabled:false,minutesDisabled:running,text:Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')+(running?'':' — пауза'),buttonText:running?'Пауза':'Продолжить таймер',seconds};
    }
    function tick(){const s=status();onTick(s);return s}
    function start(minutes){
      const a=current();
      if(!active(a)||run||root.document?.visibilityState==='hidden')return false;
      if(!a.timerStarted){a.durationMinutes=validDuration(minutes??a.durationMinutes??(typeof durationMinutes==='function'?durationMinutes():durationMinutes));a.timerElapsedMs=0;a.timerStarted=true}
      if(remaining(a)<=0)return false;
      run={attempt:a,since:now(),baseElapsed:saved(a)};store.save();tick();return true;
    }
    function pause(){if(!run)return false;const a=run.attempt;a.timerElapsedMs=elapsed(a);run=null;store.save();tick();return true}
    function reset(){const a=current();if(!active(a))return false;pause();a.timerStarted=false;a.timerElapsedMs=0;store.save();tick();return true}
    function setDuration(n){const a=current();if(!active(a)||run)return false;a.durationMinutes=validDuration(n);a.timerElapsedMs=saved(a);store.save();tick();return true}
    const unsubscribe=store.beforeChange(pause);
    const visibility=()=>{if(root.document.visibilityState==='hidden')pause()};
    root.document?.addEventListener('visibilitychange',visibility);root.addEventListener?.('pagehide',pause);
    function dispose(){pause();unsubscribe();root.document?.removeEventListener('visibilitychange',visibility);root.removeEventListener?.('pagehide',pause)}
    return {start,pause,reset,setDuration,elapsed,remaining,status,tick,dispose,get running(){return !!run}};
  }
  return {createTimer};
};
