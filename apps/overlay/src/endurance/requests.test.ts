
// @vitest-environment jsdom
import {test,expect,vi,onTestFinished} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {LivePlan,type LiveProps} from '../../../../packages/planner-ui/src/LivePlan';
import {words} from '../../../../packages/planner-ui/src/words';

test.each(['decline','expired','removed'])('discard draft on %s',async(mode)=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.useFakeTimers();
  const el=document.body.appendChild(document.createElement('div'));
  const root=createRoot(el);
  onTestFinished(()=>{act(()=>root.unmount());el.remove();vi.useRealTimers();vi.unstubAllGlobals()});
  const stints=[0,1,2].map(i=>({id:String(i),driverId:i===2?'n':'m',spotterId:'b',from:i*1800000,to:(i+1)*1800000}));
  const s:LiveProps['snapshot']={key:{teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'},serverMs:1000,live:true,
    version:1,inputRevision:1,forecastRevision:1,seq:1,source:null,updatedMs:1000,events:[],plan:{stints},
    forecast:{starts:stints.map(v=>v.from),stints:stints.map(v=>({id:v.id,startMs:v.from,endMs:v.to,laps:0,source:'live'}))},
    race:{index:0,startMs:0,pitSeconds:0,finishMs:5400000,stops:[]}};
  const assigned=['m','n','b'];
  const render=()=>act(()=>root.render(createElement(LivePlan,{actor:{memberId:'m',teamId:'t',role:'member'},assigned,
    availability:[{memberId:'n',windows:[[1000000,5400000]]}],
    people:assigned.map(id=>({id,name:id})),fairShare:false,t:words('en'),snapshot:s,send:async()=>s})));
  render();
  act(()=>el.querySelector<HTMLButtonElement>('[aria-label="Stint 2 · n"]')!.click());
  act(()=>[...el.querySelectorAll('button')].find(v=>v.textContent==='Drive')!.click());
  expect(el.textContent).toContain('Request earlier handover');
  s.requests=[{memberId:'n',id:'r',sender:'m',stintId:'1',role:'driver',start:1800000,end:3600000,arrival:600000,
    previous:3600000,expires:2000,version:1,inputRevision:1,forecastRevision:1}];
  render();
  expect(el.textContent).not.toContain('Request earlier handover');
  if(mode==='expired')act(()=>vi.advanceTimersByTime(1000));
  else{
    if(mode==='removed'){s.requests=[];s.serverMs=2000}
    else s.requests=[{...s.requests[0]!,accepted:false}];
    render();
  }
  expect(el.textContent).not.toContain('Apply changes');
  expect(el.textContent).toContain('Draft discarded');
});
