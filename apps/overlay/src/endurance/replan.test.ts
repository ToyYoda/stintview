// @vitest-environment jsdom
import {test,expect,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {LivePlan,type LiveProps} from '../../../../packages/planner-ui/src/LivePlan';
import {words} from '../../../../packages/planner-ui/src/words';
import {previewLive} from '../../../../packages/planner/src/endurance/replan';

test('live diff preserves a parallel spotter change and distinguishes identical names and fractional minutes',async({onTestFinished})=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const el=document.body.appendChild(document.createElement('div'));
  const root=createRoot(el);
  onTestFinished(()=>{act(()=>root.unmount());el.remove();vi.unstubAllGlobals()});
  const stints=[0,1].map(i=>({id:String(i),driverId:'m',spotterId:'b',from:i*600000,to:(i+1)*600000}));
  const s:LiveProps['snapshot']={key:{teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'},serverMs:1000,live:true,
    version:1,inputRevision:1,forecastRevision:1,seq:1,source:null,updatedMs:1000,events:[],plan:{stints},
    forecast:{starts:[0,600000],stints:stints.map(v=>({id:v.id,startMs:v.from,endMs:v.to,laps:0,source:'live'}))},
    race:{index:0,startMs:0,pitSeconds:0,finishMs:1800000,stops:[]}};
  const assigned=['m','n','b','c'];
  const send=vi.fn<LiveProps['send']>(async()=>s);
  const render=()=>act(()=>root.render(createElement(LivePlan,{actor:{memberId:'m',teamId:'t',role:'member'},assigned,
    people:assigned.map(id=>({id,name:'mn'.includes(id)?'Alex':id})),fairShare:false,t:words('en'),snapshot:s,send})));
  const click=async(text:string)=>act(async()=>[...el.querySelectorAll('button')].find(v=>v.textContent===text)!.click());
  render();
  act(()=>el.querySelector<HTMLButtonElement>('[aria-label="Stint 2 · Alex [n]"]')!.click());
  await click('Drive');
  stints[1]!.spotterId='c';
  s.version++;
  render();
  await click('Compare with latest');
  const diff=()=>[...el.querySelectorAll('p')].find(v=>v.textContent?.includes('→'))?.textContent;
  expect.soft(diff()).toContain('Alex [m]');
  expect.soft(diff()).toContain('Alex [n]');
  const input=el.querySelector('input')!;
  act(()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'10.01');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  });
  expect.soft(diff()).toContain('10.01');
  act(()=>el.querySelector<HTMLButtonElement>('[aria-label="Stint 2 · Alex [m]"]')!.click());
  await click('Drive');
  expect(diff()).toContain('10.01');
  await click('Undo');
  await click('Apply changes');
  const [cmd]=send.mock.calls[0]!;
  expect(cmd.action).toMatchObject({changes:[{id:'1',driverId:'n',minutes:10.01}]});
  if(cmd.action.type!=='replan')throw Error('missing replan');
  expect(cmd.action.changes[0]).not.toHaveProperty('spotterId');
  expect(previewLive(s,cmd.action)).toMatchObject({plan:{stints:[stints[0],{driverId:'n',spotterId:'c'}]}});
});
