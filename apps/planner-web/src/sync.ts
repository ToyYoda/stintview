import {request,teamPath} from './api';
import type {Action,CloudHint,Command,Snapshot} from '../../../packages/protocol/src/cloud';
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

/** Without a socket the page asks every minute, with one it only checks now and then for a lost hint. */
const POLL_MS=60000,CHECK_MS=300000;
export function parseHint(data:unknown):CloudHint|undefined{
  try{return JSON.parse(typeof data==='string'?data:new TextDecoder().decode(data as ArrayBuffer))}catch{return}
}
// Hints carry no plan data. They name the plan, roster or inbox to load again.
export function watch(teamId:string,load:()=>void,offline:()=>void,hint:(h:CloudHint)=>void=()=>load()){
  let loaded=Date.now();
  let missed=false;
  function reload(){loaded=Date.now();missed=false;load()}
  let stopped=false;
  let timer:number;
  let socket:WebSocket|undefined;
  function connect(){
    if(stopped||!navigator.onLine||socket)return;
    const url=new URL('/api/v1'+teamPath(teamId)+'/stream?planner=1',location.href);
    url.protocol=location.protocol==='https:'?'wss:':'ws:';
    socket=new WebSocket(url);
    socket.onopen=reload;
    socket.binaryType='arraybuffer';
    socket.onmessage=({data})=>{
      const h=parseHint(data);
      // A page in the background catches up once when it is opened again.
      if(document.hidden)missed=true;
      else if(h)hint(h);
      else reload();
    };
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
  const due=()=>Date.now()-loaded>=(socket?.readyState===1?CHECK_MS:POLL_MS);
  const poll=window.setInterval(()=>{if(navigator.onLine&&!document.hidden&&due())reload()},15000);
  function visible(){if(!document.hidden&&navigator.onLine&&(missed||due()))reload()}
  document.addEventListener('visibilitychange',visible);
  connect();
  return ()=>{
    stopped=true;
    socket?.close();
    clearTimeout(timer);
    clearInterval(poll);
    document.removeEventListener('visibilitychange',visible);
    window.removeEventListener('online',reconnect);
    window.removeEventListener('offline',offline);
  };
}
