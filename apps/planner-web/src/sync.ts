import {request,teamPath} from './api';
import type {Action,Command,Snapshot} from '../../../packages/protocol/src/cloud';
export type {Snapshot};

export async function dispatch(current:Snapshot,action:Action){
  if(!navigator.onLine)throw Error('offline');
  const {key,version:baseVersion,inputRevision}=current;
  const command:Command={key,commandId:crypto.randomUUID(),baseVersion,inputRevision,action};
  const send=()=>request<Snapshot>(teamPath(key.teamId)+'/commands',command);
  try{return await send()}
  catch(e){
    if(!(e instanceof TypeError)||!navigator.onLine)throw e;
    return send();
  }
}

// Hints carry no plan data. Fetch the complete snapshot for every advance, including gaps.
export function watch(teamId:string,reload:()=>void,offline:()=>void){
  let stopped=false;
  let timer:number;
  let socket:WebSocket|undefined;
  function connect(){
    if(stopped||!navigator.onLine||socket)return;
    const url=new URL('/api/v1'+teamPath(teamId)+'/stream?planner=1',location.href);
    url.protocol=location.protocol==='https:'?'wss:':'ws:';
    socket=new WebSocket(url);
    socket.onopen=reload;
    socket.onmessage=reload;
    socket.onclose=()=>{
      socket=undefined;
      if(stopped)return;
      offline();
      timer=window.setTimeout(connect,10000);
    };
  }
  function reconnect(){reload();connect()}
  window.addEventListener('online',reconnect);
  window.addEventListener('offline',offline);
  const poll=window.setInterval(()=>{if(navigator.onLine)reload()},60000);
  connect();
  return ()=>{
    stopped=true;
    socket?.close();
    clearTimeout(timer);
    clearInterval(poll);
    window.removeEventListener('online',reconnect);
    window.removeEventListener('offline',offline);
  };
}
