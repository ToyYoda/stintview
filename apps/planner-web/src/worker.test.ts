import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {expect,test,vi} from 'vitest';
import {pushMessage} from './i18n';

test('notification language persists after the worker restarts',async()=>{
  const worker=readFileSync(new URL('../public/sw.js',import.meta.url),'utf8')
    .replace('/*pushMessage*/{}',JSON.stringify(pushMessage));
  const prefs=new Map<string,Response>();
  const cache={put:(k:string,v:Response)=>prefs.set(k,v),match:(k:string)=>prefs.get(k)?.clone()};
  const showNotification=vi.fn();
  const handlers=new Map<string,(e:unknown)=>void>();
  const restart=()=>runInNewContext(worker,{Response,caches:{open:async()=>cache},self:{
    addEventListener:(name:string,handler:(e:unknown)=>void)=>handlers.set(name,handler),
    registration:{showNotification},navigator:{language:'de'}
  }});
  const fire=(name:string,language?:string)=>new Promise(resolve=>handlers.get(name)!({data:{language},waitUntil:resolve}));
  restart();
  for(const lang of ['en','de'] as const){
    await fire('message',lang);
    restart();
    await fire('push');
    expect(showNotification).toHaveBeenLastCalledWith('StintView',expect.objectContaining({body:pushMessage[lang]}));
  }
});
