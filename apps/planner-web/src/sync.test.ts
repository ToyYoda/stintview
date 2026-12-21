// @vitest-environment jsdom
import {expect,test,vi} from 'vitest';
import {watch} from './sync';

test('an open socket replaces polling, a hint names what changed',({onTestFinished})=>{
  vi.useFakeTimers();
  const sockets:any[]=[];
  vi.stubGlobal('WebSocket',class{readyState=1;constructor(){sockets.push(this)}close(){}});
  let hidden=false;
  vi.spyOn(document,'hidden','get').mockImplementation(()=>hidden);
  const load=vi.fn(),hint=vi.fn(),offline=vi.fn();
  const stop=watch('t',load,offline,hint);
  onTestFinished(()=>{stop();vi.useRealTimers();vi.restoreAllMocks();vi.unstubAllGlobals()});
  sockets[0].onopen?.();
  load.mockClear();
  vi.advanceTimersByTime(240000);
  expect(load).not.toHaveBeenCalled();
  vi.advanceTimersByTime(75000);
  expect(load).toHaveBeenCalledTimes(1);
  const send=(v:unknown)=>sockets.at(-1).onmessage({data:new TextEncoder().encode(JSON.stringify(v)).buffer});
  send({inbox:true});
  expect(hint).toHaveBeenLastCalledWith({inbox:true});
  expect(load).toHaveBeenCalledTimes(1);
  // In the background nothing loads. Opening the page again catches up once.
  hidden=true;
  send({roster:true});
  send({roster:true});
  vi.advanceTimersByTime(900000);
  expect(hint).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledTimes(1);
  hidden=false;
  document.dispatchEvent(new Event('visibilitychange'));
  expect(load).toHaveBeenCalledTimes(2);
});
