// @vitest-environment jsdom
import {expect,test,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {PlanPage} from './PlanPage';
import {Calendar} from './Calendar';
import {words} from './i18n';
import {request,type Roster} from './api';

test('mobileSignUp',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('innerWidth',360);
  let stream!:WebSocket;
  vi.stubGlobal('WebSocket',class{constructor(){stream=this as unknown as WebSocket}close(){}});
  const race={slotId:'s',eventId:'e',seriesId:'NEC',layout:'GP',classes:['GT'],
    startMs:Date.parse('2026-10-24T23:00Z'),durationSec:21600};
  const key={teamId:'a',carEntryId:'first',slotId:'s',eventId:'e'};
  const roster:Roster={role:'member',memberId:'m',profile:{displayName:'M',maxDrive:2,maxActive:3},
    members:[],registrations:[]};
  vi.stubGlobal('fetch',vi.fn(async (url:string,init:RequestInit)=>{
    if(url.endsWith('/session'))return Response.json({csrf:'x'});
    if(init?.body){
      const body=JSON.parse(String(init.body));
      expect(new Headers(init.headers).get('x-csrf-token')).toBe('x');
      roster.registrations=[{...body,memberId:'m',windows:body.windows.map((w:string[])=>w.map(Date.parse))}];
      return new Response(null,{status:204});
    }
    if(url.includes('/snapshot?'))return Response.json({key,events:[],forecast:{starts:[]},plan:{stints:[]},version:0,inputRevision:0});
    if(url.endsWith('/training'))return Response.json([]);
    return Response.json(url.endsWith('/catalog')?[race]:url.endsWith('/races')?[{race,key}]:roster);
  }));
  const el=document.body.appendChild(document.createElement('div'));
  const root=createRoot(el);
  const onExpired=vi.fn();
  const render=async(lang:'de'|'en',key=lang)=>act(async()=>root.render(createElement(Calendar,{teamId:'a',t:words(lang),key,onExpired,slot:'s',go:()=>{}})));
  const click=async(text:string)=>act(async()=>Array.from(el.querySelectorAll('button')).find(b=>b.textContent===text)!.click());
  await render('de');
  expect(el.textContent).not.toContain('Fahrzeug hinzufügen');
  await click('Zeitfenster hinzufügen');
  await click('Zeitfenster hinzufügen');
  const times=el.querySelectorAll<HTMLInputElement>('input[type=datetime-local]');
  for(const [i,time] of ['2026-10-24T23:00','2026-10-25T01:00','2026-10-25T02:30','2026-10-25T03:30'].entries()){
    await act(async()=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(times[i],time);
      times[i]!.dispatchEvent(new Event('input',{bubbles:true}));
    });
  }
  await click('Anmeldung speichern');
  expect((await request<Roster>('/teams/a/roster')).registrations[0]!.windows).toHaveLength(2);
  await render('en','de');
  expect.soft(el.querySelector('[role=status]')?.textContent).toBe('Saved');
  await render('en');
  expect(el.querySelectorAll('input[type=datetime-local]')).toHaveLength(4);
  await click('Remove');
  await click('Save registration');
  expect(roster.registrations[0]!.windows).toHaveLength(1);
  const locked=()=>el.querySelector('fieldset')!.disabled;
  await act(async()=>stream.onclose!(new CloseEvent('close')));
  expect.soft(locked()).toBe(true);
  const healthy=fetch;
  vi.stubGlobal('fetch',async()=>new Response(null,{status:503}));
  await act(async()=>{window.dispatchEvent(new Event('online'))});
  expect.soft(locked()).toBe(true);
  vi.stubGlobal('fetch',healthy);
  await act(async()=>{window.dispatchEvent(new Event('online'))});
  expect(locked()).toBe(false);
  vi.stubGlobal('fetch',async()=>new Response(null,{status:503}));
  await act(async()=>stream.onmessage!(new MessageEvent('message')));
  expect.soft(locked()).toBe(true);
  vi.stubGlobal('fetch',healthy);
  await act(async()=>stream.onmessage!(new MessageEvent('message')));
  vi.stubGlobal('fetch',async()=>new Response(null,{status:401}));
  await click('Save registration');
  expect(onExpired).toHaveBeenCalledOnce();
  act(()=>root.unmount());
  vi.unstubAllGlobals();
});

test('both instances of 02:30 are selectable in Berlin',async()=>{
  const {Moment}=await import('./Availability');
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const el=document.createElement('div');
  const root=createRoot(el);
  const set=vi.fn();
  act(()=>root.render(createElement(Moment,{label:'Von',t:words('de'),timezone:'Europe/Berlin',
    value:'2026-10-25T02:30+02:00',set})));
  const select=el.querySelector('select')!;
  expect(Array.from(select.options,o=>o.text)).toEqual(['UTC+02:00','UTC+01:00']);
  act(()=>{
    select.selectedIndex=1;
    select.dispatchEvent(new Event('change',{bubbles:true}));
  });
  expect(set).toHaveBeenCalledWith('2026-10-25T02:30+01:00');
  act(()=>root.unmount());
  vi.unstubAllGlobals();
});

test('manual duration shows unknown laps and localized rest',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  document.documentElement.lang='de';
  const key={teamId:'a',carEntryId:'first',slotId:'s',eventId:'e'};
  const rootNode=document.createElement('div');
  const root=createRoot(rootNode);
  const props={entry:{key,race:{startMs:0,durationSec:3600,rules:{fairShare:true}}},
    roster:{role:'chief',members:[],registrations:['d','s','r'].map(memberId=>({
      memberId,slotId:'s',carEntryId:'first',windows:[[-1200000,3600000]]}))},
    snapshots:[],training:[],t:words('de'),current:{key,version:1,
      plan:{stints:[{id:'one',driverId:'d',spotterId:'s'}]}}} as unknown as Parameters<typeof PlanPage>[0];
  await act(async()=>root.render(createElement(PlanPage,props)));
  expect(rootNode.textContent).toContain('Pflicht — · Geplant — · Noch nötig —');
  expect(rootNode.textContent).toContain('Längste Ruhe 1,0 h');
  await act(async()=>root.unmount());
  vi.unstubAllGlobals();
});

test('two tabs keep a local draft on the original revision',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const sockets:WebSocket[]=[];
  vi.stubGlobal('WebSocket',class{constructor(){sockets.push(this as unknown as WebSocket)}close(){}});
  const race={slotId:'s',eventId:'e',seriesId:'NEC',layout:'GP',classes:['GT'],startMs:0,durationSec:3600};
  const key={teamId:'a',carEntryId:'first',slotId:'s',eventId:'e'};
  const snapshot={key,events:[],forecast:{starts:[]},version:1,inputRevision:1,plan:{stints:[]}};
  vi.stubGlobal('fetch',vi.fn(async (url:string)=>Response.json(url.endsWith('/catalog')?[race]:
    url.endsWith('/races')?[{race,key}]:url.includes('/snapshot?')?snapshot:url.endsWith('/training')?[]:
    {role:'chief',memberId:'c',members:[],registrations:[],profile:{displayName:'C',maxDrive:2,maxActive:3}})));
  const tabs=[document.createElement('div'),document.createElement('div')];
  const roots=tabs.map(el=>createRoot(el));
  await act(async()=>roots.forEach(root=>root.render(createElement(Calendar,{teamId:'a',t:words('de'),onExpired:vi.fn(),slot:'s',go:()=>{}}))));
  const field=()=>tabs[0]!.querySelectorAll<HTMLInputElement>('.sv-settings input')[0]!;
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field(),'83');
    field().dispatchEvent(new Event('input',{bubbles:true}));
  });
  for(const k of ['version','inputRevision'] as const){
    snapshot[k]++;
    await act(async()=>sockets.forEach(s=>s.onmessage!(new MessageEvent('message'))));
    expect(field().value).toBe('83');
    expect(tabs[0]!.textContent).toContain(words('de')('conflict'));
    expect(tabs[1]!.textContent).not.toContain(words('de')('conflict'));
  }
  await act(async()=>Array.from(tabs[0]!.querySelectorAll('button')).find(b=>b.textContent==='Verwerfen')!.click());
  expect(field().value).toBe('100');
  expect(tabs[0]!.textContent).not.toContain(words('de')('conflict'));
  await act(async()=>roots.forEach(root=>root.unmount()));
  vi.unstubAllGlobals();
});

test('saved availability reaches an open draft and marks people who are away',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  document.documentElement.lang='de';
  const sent:any[]=[];
  vi.stubGlobal('Worker',class{postMessage(m:unknown){sent.push(m)}terminate(){}});
  const key={teamId:'a',carEntryId:'first',slotId:'s',eventId:'e'};
  const el=document.createElement('div');
  const root=createRoot(el);
  const props=(end:number)=>({entry:{key,race:{startMs:0,durationSec:7200}},
    roster:{role:'chief',members:[],registrations:['d','s','r'].map(memberId=>({maxDrive:9,maxActive:9,
      memberId,slotId:'s',carEntryId:'first',windows:[[-1200000,memberId==='d'?end:7200000]]}))},
    snapshots:[],training:[],t:words('de'),current:{key,version:1,inputRevision:end,
      plan:{stints:['one','two'].map(id=>({id,driverId:'d',spotterId:'s'}))}}} as unknown as Parameters<typeof PlanPage>[0]);
  const render=(end:number)=>act(async()=>root.render(createElement(PlanPage,props(end))));
  const cell=(n:number)=>el.querySelector(`[aria-label^="Stint ${n} · d"]`)!;
  await render(7200000);
  expect(cell(2).className).not.toContain('away');
  // An open draft kept the windows it was started with, so the planner ignored the change.
  const field=el.querySelectorAll<HTMLInputElement>('.sv-settings input')[0]!;
  await act(async()=>{
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(field,'83');
    field.dispatchEvent(new Event('input',{bubbles:true}));
  });
  await render(3600000);
  expect(field.value).toBe('83');
  expect(el.textContent).not.toContain(words('de')('conflict'));
  expect(cell(1).className).not.toContain('away');
  expect(cell(2).className).toContain('away');
  expect(el.textContent).toContain(words('de')('awayStints'));
  await act(async()=>Array.from(el.querySelectorAll('button')).find(b=>b.textContent===words('de')('generate'))!.click());
  expect(sent.at(-1).input.participants.find((p:any)=>p.memberId==='d').windows).toEqual([[-1200000,3600000]]);
  await act(async()=>root.unmount());
  vi.unstubAllGlobals();
});
