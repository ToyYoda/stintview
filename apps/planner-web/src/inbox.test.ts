
// @vitest-environment jsdom
import {expect,test,vi} from 'vitest';
import {act,createElement} from 'react';
import {createRoot} from 'react-dom/client';
import {Inbox,Offline} from './Inbox';
import {words} from './i18n';
import {identify,saveView,readView,clearView} from './offline';

test('offline projection cannot confirm, switch or restore another account',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  const el=document.createElement('main');
  const root=createRoot(el);
  identify('one',['a']);
  const cars=[{car:'first',race:'Local',stints:[{start:0,driver:'A',spotter:'B'}],version:5}];
  saveView('one',cars,'a');
  await act(()=>root.render(createElement(Offline,{view:readView()!,t:words('de')})));
  expect(el.textContent).toContain('Local');
  expect(el.querySelector('button')).toBeNull();
  identify('two',['a']);
  saveView('one',cars,'a');
  expect(readView()).toBeNull();
  saveView('two',cars,'a');
  clearView();
  expect(readView()).toBeNull();
  expect(localStorage.length).toBe(0);
  await act(()=>root.unmount());
  vi.unstubAllGlobals();
});

test('denied permission leaves a readable inbox and no subscription',async()=>{
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT',true);
  vi.stubGlobal('PushManager',class{});
  vi.stubGlobal('Notification',{requestPermission:async()=>'denied'});
  Object.defineProperty(navigator,'serviceWorker',{value:{},configurable:true});
  const get=vi.fn(async()=>Response.json([{id:'a',key:{carEntryId:'first'},memberId:'a',
    start:0,type:'arrival',delivery:'queued',seen:0}]));
  vi.stubGlobal('fetch',get);
  const el=document.createElement('main');
  const root=createRoot(el);
  await act(async()=>root.render(createElement(Inbox,{teamId:'t',pushKey:'fake',checked:0,
    select:vi.fn(),names:new Map(),t:words('de')})));
  await act(async()=>el.querySelector('button')!.click());
  expect(el.textContent).toContain('Nur Postfach');
  expect(el.textContent).toContain('Push nicht verfügbar');
  expect(get).toHaveBeenCalledTimes(1);
  await act(()=>root.unmount());
  Reflect.deleteProperty(navigator,'serviceWorker');
  vi.unstubAllGlobals();
});

test('revoking A clears its view before B can load, including late writes',()=>{
  identify('one',['a','b']);
  saveView('one',[],'a');
  expect(readView()).not.toBeNull();
  identify('one',['b']);
  expect(readView()).toBeNull();
  saveView('one',[],'a');
  expect(readView()).toBeNull();
  saveView('one',[],'b');
  expect(readView()?.teamId).toBe('b');
  clearView();
});
