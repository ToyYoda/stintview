import {time,type Env} from './env';
import type {Reminder} from './reminders';

export function allowed(endpoint:unknown):endpoint is string{
  if(typeof endpoint!=='string'||endpoint.length>2048)return false;
  try{
    const u=new URL(endpoint);
    return u.protocol==='https:'&&!u.port&&!u.username&&!u.password&&!u.hash&&
      // Edge on Windows uses regional hosts below notify.windows.com.
      (['fcm.googleapis.com','updates.push.services.mozilla.com','web.push.apple.com'].includes(u.hostname)||
        /^[a-z0-9-]+\.notify\.windows\.com$/.test(u.hostname));
  }catch{return false}
}

const encode=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const json=(value:unknown)=>encode(new TextEncoder().encode(JSON.stringify(value)));
export type Delivery='queued'|'sent'|'failed';
export function push(env:Env,send:(url:string,init:RequestInit)=>Promise<Response>=fetch){
  async function notify(r:Reminder & {type?:string},record?:(member:string,status:Delivery)=>void,
    current=()=>true):Promise<Delivery>{
    if(!env.VAPID_PRIVATE||!env.VAPID_PUBLIC)return 'queued';
    const {results}=await env.DB.prepare('SELECT subscription,memberId FROM subscriptions JOIN members USING(memberId) WHERE teamId=? AND (?=1 OR memberId=?)')
      .bind(r.key.teamId,r.type==='missing'?1:0,r.memberId).all<{subscription:string;memberId:string}>();
    if(!results.length)return 'queued';
    const sent=new Set<string>();
    for(const {subscription,memberId} of results){
      try{
        if(!allowed(subscription))throw Error();
        const key=await crypto.subtle.importKey('jwk',JSON.parse(env.VAPID_PRIVATE),{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
        const token=json({typ:'JWT',alg:'ES256'})+'.'+json({aud:new URL(subscription).origin,
          exp:Math.floor(time(env)/1000)+3600,sub:env.ORIGIN});
        const sig=await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,new TextEncoder().encode(token));
        if(!current())return 'failed';
        // Empty Web Push payload. Only the installed worker supplies text and destination.
        const res=await send(subscription,{method:'POST',redirect:'manual',signal:AbortSignal.timeout(5000),
          headers:{TTL:'120',Authorization:'vapid t='+token+'.'+encode(new Uint8Array(sig))+', k='+env.VAPID_PUBLIC}});
        if(res.status===410||res.status===404)await env.DB.prepare('DELETE FROM subscriptions WHERE memberId=? AND subscription=?')
          .bind(memberId,subscription).run();
        if(res.ok)sent.add(memberId);
      }catch{/* Leave the durable notice available on network or key errors. */}
      record?.(memberId,sent.has(memberId)?'sent':'failed');
    }
    return sent.size?'sent':'failed';
  }
  return {notify};
}
