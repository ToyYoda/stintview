// @vitest-environment jsdom
import {expect,test,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {History} from '@stintview/planner-ui';
import type {Snapshot,DutyAction} from '../../../packages/protocol/src/cloud';
import {dutyEvent} from '../../cloud/src/presence';

test('device B must explicitly join the next attendance period even if it missed checkout',async({onTestFinished})=>{
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const el=document.body.appendChild(document.createElement('div'));
  const root=createRoot(el);
  onTestFinished(()=>{act(()=>root.unmount());el.remove();vi.useRealTimers();vi.unstubAllGlobals()});
  const s:Snapshot={live:true,key:{teamId:'t',eventId:'e',slotId:'s',carEntryId:'c'},events:[],serverMs:1000,
    seq:0,version:1,inputRevision:1,forecastRevision:0,updatedMs:0,source:null,plan:{stints:[]},forecast:{starts:[]},
    race:{index:0,startMs:0,pitSeconds:0,finishMs:10000000,stops:[]}};
  const a=(action:DutyAction)=>{
    const race=dutyEvent(s,action,{memberId:'m',teamId:'t',userId:'u',role:'member'},['m']);
    if(!race)return false;
    s.events.push({race,type:action.type,seq:++s.seq,memberId:'m',at:s.serverMs});
    return true;
  };
  const b=vi.fn(async(action:DutyAction)=>a(action));
  const render=()=>act(()=>root.render(createElement(History,{snapshot:structuredClone(s),me:'m',people:[],chief:false,
    fairShare:false,send:b,t:k=>k})));
  a({type:'checkIn'});
  render();
  await act(async()=>el.querySelector('button')!.click());
  render();
  await act(async()=>{vi.advanceTimersByTime(60000)});
  expect(b).toHaveBeenCalledTimes(2);
  const delayed=b.mock.calls[1]![0];
  a({type:'checkOut'});
  a({type:'checkIn'});
  expect(a(delayed)).toBe(false);
  render();
  await act(async()=>{vi.advanceTimersByTime(60000)});
  expect(b).toHaveBeenCalledTimes(2);
});
