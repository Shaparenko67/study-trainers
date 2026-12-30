/* Independent TrainerVariants navigation module. Assembled by tools/build-trainer-variants.cjs. */
module.exports=function(root){
  'use strict';
  function replaceTicketURL(a,{history=root.history,location=root.location,stateKey,codeFor=a=>a.code}={}){
    if(!history||!location)return false;
    try{
      const url=new URL(location.href),state={...history.state};
      if(a){url.searchParams.set('ticket',codeFor(a));if(stateKey)state[stateKey]=a.id}
      else{url.searchParams.delete('ticket');if(stateKey)delete state[stateKey]}
      history.replaceState(state,'',url);return true;
    }catch{return false}
  }
  return {replaceTicketURL};
};
