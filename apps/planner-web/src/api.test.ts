import {expect,test,vi} from 'vitest';
import {forget,replyOf,request} from './api';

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

test('the write token is asked for once and renewed when the server rejects it',async()=>{
  forget();
  let valid='one',user='u';
  const calls:string[]=[];
  vi.stubGlobal('fetch',vi.fn(async(url:string,init:RequestInit)=>{
    calls.push(url.replace('/api/v1',''));
    if(url.endsWith('/session'))return Response.json({userId:user,csrf:valid});
    return new Response(null,{status:new Headers(init.headers).get('x-csrf-token')===valid?204:403});
  }));
  await request('/a',{});
  await request('/b',{});
  expect(calls).toEqual(['/session','/a','/b']);
  valid='two';
  await request('/c',{});
  expect(calls.slice(3)).toEqual(['/c','/session','/c']);
  // Somebody else signed in: never repeat the action in their name.
  valid='three';user='v';
  await expect(request('/d',{})).rejects.toThrow('401');
  expect(calls.filter(c=>c==='/d')).toHaveLength(1);
  forget();
  vi.unstubAllGlobals();
});
