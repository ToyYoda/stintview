import {expect,test,vi} from 'vitest';
import {replyOf,request} from './api';

test('typed command refusals reach the panel',async()=>{
  const answers:[number,unknown][]=[[422,{error:'consent-required'}],[409,{error:'conflict',current:{version:3}}],[403,null],[500,{error:'invalid'}]];
  vi.stubGlobal('fetch',vi.fn(async(url:string)=>url.endsWith('/session')?Response.json({csrf:'x'}):
    new Response(JSON.stringify(answers[0]![1]),{status:answers.shift()![0]})));
  const failed=async()=>request('/teams/t/commands',{}).then(()=>undefined,(e:unknown)=>e);
  expect(replyOf(await failed())).toEqual({error:'consent-required'});
  expect(replyOf(await failed())).toEqual({error:'conflict',current:{version:3}});
  const plain=await failed();
  expect(replyOf(plain)).toBeUndefined();
  expect((plain as Error).message).toBe('403');
  expect(replyOf(await failed())).toBeUndefined();
  vi.unstubAllGlobals();
});
