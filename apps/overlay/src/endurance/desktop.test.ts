// @vitest-environment jsdom
import {test,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {DesktopLive} from './DesktopLive';

test('desktop preserves draft across a failed poll, locks writes and hides on unbind',async({onTestFinished})=>{
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const el=document.body.appendChild(document.createElement('div'));
  const root=createRoot(el);
  onTestFinished(()=>{act(()=>root.unmount());el.remove();vi.useRealTimers();vi.unstubAllGlobals()});
  const stints=[0,1].map(i=>({id:String(i),driverId:'m',spotterId:'b',from:i*600000,to:(i+1)*600000}));
  const data={actor:{memberId:'m',role:'member'},assigned:['m','b'],people:[],fairShare:false,
    snapshot:{key:{carEntryId:'c'},serverMs:1000,live:true,events:[],plan:{stints},
      forecast:{starts:[0,600000],stints:stints.map(v=>({id:v.id,startMs:v.from,endMs:v.to,laps:0}))},
      race:{index:0,startMs:0,pitSeconds:0,finishMs:1200000,stops:[]}}};
  const endurance=vi.fn().mockResolvedValueOnce(data).mockRejectedValueOnce(Error('offline'))
    .mockResolvedValueOnce(data).mockResolvedValueOnce(null);
  vi.stubGlobal('stintview',{endurance});
  await act(async()=>root.render(createElement(DesktopLive,{lang:'en'})));
  expect(el.querySelector('details')?.open).toBe(false);
  expect(el.querySelector('summary')?.textContent).toContain('Stint 1');
  expect(el.querySelector('summary')?.textContent).toContain('Pit');
  el.querySelector('summary')!.click();
  const input=el.querySelector('input[type=number]')!;
  act(()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'8');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  const poll=(ms=30000)=>act(async()=>vi.advanceTimersByTimeAsync(ms));
  await poll();
  expect(el.textContent).toContain('read-only');
  expect(input.matches(':disabled')).toBe(true);
  await poll(10000);
  expect(input.matches(':disabled')).toBe(false);
  expect(el.textContent).toContain('Apply changes');
  await poll();
  expect(el.innerHTML).toBe('');
});
