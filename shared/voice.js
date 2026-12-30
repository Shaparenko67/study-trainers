/* Local/system dictation service; no journal, storage or auto recording. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  if(root)root.TrainerVoice=api;
})(typeof window==='object'?window:null,function(root){
"use strict";
let speech=null, worker=null;
const voiceWorkerUrl=root?.document?.currentScript?.src?new URL(root.document.currentScript.dataset.workerSrc||"voice-worker.js?v=4",root.document.currentScript.src):null;
let preferLocal=false;
function appendSpeech(target,text){
 if(!target.isConnected||!text.trim())return false;
 target.value+=(target.value?" ":"")+text.trim();
 target.dispatchEvent(new Event("input",{bubbles:true}));return true;
}
function keyboardFallback(target,status,message){
 status.textContent=message+" Откройте сайт в Chrome или используйте микрофон клавиатуры.";
 target.focus();
}
async function transcribeLocal(audio,status){
 if(!worker)worker=new Worker(voiceWorkerUrl,{type:"module"});
 const w=worker;
 return new Promise((resolve,reject)=>{
  const finish=(error,text)=>{clearTimeout(timer);w.onmessage=null;w.onerror=null;if(error){w.terminate();if(worker===w)worker=null;reject(error)}else resolve(text)};
  const timer=setTimeout(()=>finish(new Error("Превышено время распознавания")),300000);
  w.onmessage=e=>{const m=e.data;if(m.type==="status")status.textContent=m.text;else if(m.type==="done")finish(null,m.text);else if(m.type==="error")finish(new Error(m.text))};
  w.onerror=()=>finish(new Error("Не удалось загрузить модель"));
  try{w.postMessage({audio},[audio.buffer])}catch(e){finish(e)}
 });
}
async function localDictate(target,button,status){
 if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder||!(window.AudioContext||window.webkitAudioContext)||!window.Worker){
  keyboardFallback(target,status,"Этот браузер не предоставляет доступ к записи звука.");return;
 }
 const original=button.textContent;
 let stream,rec,timer,context,cancelled=false;
 const session={stop(){if(rec?.state==="recording"){rec.stop()}else if(!rec){cancelled=true;finish("Запись отменена.")}}};
 function finish(message){clearTimeout(timer);stream?.getTracks().forEach(t=>t.stop());if(context)context.close().catch(()=>{});if(speech===session){speech=null;button.textContent=original;status.textContent=message}}
 speech=session;button.textContent="Отменить";status.textContent="Разрешите микрофон. При первом распознавании загрузится модель Whisper Base.";
 try{
  stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
  if(cancelled||!target.isConnected){finish("Запись отменена.");return}
  context=new (window.AudioContext||window.webkitAudioContext)();
  rec=new MediaRecorder(stream);const chunks=[];
  rec.ondataavailable=e=>{if(e.data.size)chunks.push(e.data)};
  rec.onerror=()=>{cancelled=true;finish("Ошибка записи. Попробуйте снова.")};
  rec.onstop=async()=>{
   clearTimeout(timer);stream.getTracks().forEach(t=>t.stop());
   if(cancelled||!target.isConnected){finish("Запись отменена.");return}
   button.textContent="Распознаю…";status.textContent="Подготовка записи…";
   try{
    if(!chunks.length){finish("Нет записи. Попробуйте снова.");return}
    const data=await new Blob(chunks,{type:rec.mimeType}).arrayBuffer();
    const decoded=await context.decodeAudioData(data);
    const offline=new OfflineAudioContext(1,Math.max(1,Math.ceil(decoded.duration*16000)),16000);
    const source=offline.createBufferSource();source.buffer=decoded;source.connect(offline.destination);source.start();
    const samples=(await offline.startRendering()).getChannelData(0);
    let peak=0,sum=0;for(const sample of samples){peak=Math.max(peak,Math.abs(sample));sum+=sample*sample}
    if(samples.length<4000||peak<0.003||Math.sqrt(sum/samples.length)<0.0005){finish("Запись слишком тихая или короткая. Проверьте микрофон и повторите.");return}
    if(peak<0.5){const gain=Math.min(8,0.8/peak);for(let i=0;i<samples.length;i++)samples[i]*=gain}
    const text=await transcribeLocal(samples,status);
    finish(appendSpeech(target,text)?"Whisper Base: текст добавлен; проверьте его.":"Речь не распознана или поле закрыто.");
   }catch(e){finish("Локальная диктовка не удалась: "+e.message+". Попробуйте снова или используйте микрофон клавиатуры.")}
  };
  rec.start();button.textContent="Остановить";status.textContent="Whisper Base: говорите… Нажмите «Остановить» для распознавания (до 2 минут).";
  timer=setTimeout(()=>{if(rec.state==="recording")rec.stop()},120000);
 }catch(e){finish("Микрофон недоступен: "+e.message+". Проверьте разрешения.");if(target.isConnected)target.focus()}
}
function dictate(target,button,status,{continuous=true}={}){
 if(speech){try{speech.stop()}catch{}return}
 const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!SR||preferLocal){localDictate(target,button,status);return}
 const original=button.textContent;
 try{
  let fallback=false,received=false;
  const rec=new SR();speech=rec;rec.lang="ru-RU";rec.continuous=continuous;rec.interimResults=false;
  button.textContent="Остановить";status.textContent="Запрашиваю микрофон…";
  rec.onstart=()=>{status.textContent="Системная диктовка: говорите…"};
  rec.onresult=e=>{if(!target.isConnected){try{rec.stop()}catch{}return}const words=[];for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal)words.push(e.results[i][0].transcript);if(words.length&&appendSpeech(target,words.join(" "))){received=true;status.textContent="Системная диктовка: текст добавлен; проверьте его."}};
  rec.onerror=e=>{if(e.error==="aborted"){status.textContent="Запись отменена.";return}preferLocal=true;fallback=!received&&target.isConnected&&e.error!=="no-speech";status.textContent="Системное распознавание: "+e.error+". "+(fallback?"Переключаюсь на Whisper…":"Следующая диктовка будет локальной.")};
  rec.onend=()=>{if(speech===rec)speech=null;button.textContent=original;if(fallback&&target.isConnected){localDictate(target,button,status);return}if(status.textContent==="Системная диктовка: говорите…"||status.textContent==="Запрашиваю микрофон…")status.textContent="Запись завершена."};
  rec.start();
 }catch{speech=null;button.textContent=original;preferLocal=true;localDictate(target,button,status)}
}
return Object.freeze({dictate});
});
