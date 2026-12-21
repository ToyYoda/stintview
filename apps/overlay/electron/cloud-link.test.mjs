import { test, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { FrameBatcher } from '../../../packages/relay-core/src';
import { unpack } from '../../../packages/protocol/src';
import { cloudLink } from './cloud-link.cjs';

test('ready does not grant sending and leaving clears standby', async ({ onTestFinished }) => {
  const socket = Object.assign(new EventEmitter(), { send: vi.fn(), close: vi.fn() });
  const state = vi.fn();
  const link = cloudLink({ dial: () => socket, local: vi.fn(), state, pack:x=>x, unpack:x=>x, FrameBatcher });
  onTestFinished(await link.connectCloud('a'));
  const claim = { t:'driving', session:'race', driving:true };
  link.publishLocal(claim);
  socket.emit('message', { t:'ready', sourceId:'s' });
  expect(state).toHaveBeenLastCalledWith('connected', undefined, false);
  socket.emit('message', { t:'standby', reason:'other-session' });
  expect(state).toHaveBeenLastCalledWith('standby', 'other-session', false);
  link.publishLocal({ ...claim, driving:false });
  socket.emit('message', { t:'standby', reason:'other-session' });
  expect(state).toHaveBeenLastCalledWith('connected', undefined, false);
  link.publishLocal(claim);
  socket.emit('message', { t:'lease', sourceId:'s', sessionId:'race', epoch:1, seq:0 });
  expect(state).toHaveBeenLastCalledWith('connected', undefined, true);
});

test('singleSocket', async ({ onTestFinished }) => {
  vi.useFakeTimers({ toFake:['performance','setInterval','clearInterval','setTimeout','clearTimeout'] });
  onTestFinished(() => vi.useRealTimers());
  const socket = Object.assign(new EventEmitter(), { send: vi.fn(), close: vi.fn() });
  const dial = vi.fn(() => socket);
  const local = vi.fn();
  const link = cloudLink({ dial, local, FrameBatcher, pack:x=>x, unpack:x=>x, receive:vi.fn(), state:vi.fn() });
  const claim = { t:'driving', driving:true, session:'race', driverName:'Driver' };
  link.publishLocal(claim);
  expect(dial).toHaveBeenCalledTimes(0);
  const stop = await link.connectCloud('a');
  link.publishLocal(claim);
  link.publishLocal({ t:'session', sessionId:'race' });
  expect(local).toHaveBeenCalledTimes(3);
  expect(socket.send).not.toHaveBeenCalled();
  socket.emit('message', { t:'ready', sourceId:'s' });
  expect(socket.send).toHaveBeenCalledWith(claim);
  for (const epoch of [1,2]) {
    socket.emit('message', { t:'lease', sourceId:'s', sessionId:'race', epoch, seq:0, resync:epoch===2 });
    vi.advanceTimersByTime(200);
    expect(socket.send).toHaveBeenLastCalledWith(expect.objectContaining({ epoch, seq:0, sessionId:'race' }));
  }
  expect(dial).toHaveBeenCalledTimes(1);
  socket.emit('message', { t:'standby', reason:'other-session' });
  socket.send.mockClear();
  link.publishLocal({ t:'session', sessionId:'race' });
  vi.advanceTimersByTime(200);
  expect(socket.send).not.toHaveBeenCalled();
  expect(link.send({t:'send-message',text:'Hi',color:'red'})).toBe(true);
  socket.emit('close',4003);
  vi.advanceTimersByTime(60000);
  expect(dial).toHaveBeenCalledTimes(1);
  stop();
});

test('cloud input rate changes leave local delivery and control intact', async ({ onTestFinished }) => {
  vi.useFakeTimers({ toFake:['performance','setInterval','clearInterval'] });
  onTestFinished(() => vi.useRealTimers());
  const socket = Object.assign(new EventEmitter(), { send: vi.fn(), close: vi.fn() });
  const local = vi.fn();
  const link = cloudLink({ dial:()=>socket, local, FrameBatcher, pack:x=>x, unpack:x=>x, state:vi.fn() });
  onTestFinished(await link.connectCloud('a'));
  socket.emit('message', { t:'ready', sourceId:'s' });
  link.publishLocal({ t:'driving', driving:true, session:'race' });
  socket.emit('message', { t:'lease', sourceId:'s', sessionId:'race', epoch:1, seq:0 });
  for (const [tier, count] of [['reduced',5], ['control',0], ['full',10]]) {
    socket.emit('message', { t:'tier', tier });
    socket.send.mockClear();
    for (let i=0; i<10; i++) {
      link.publishLocal({ t:'inputs', samples:[] });
      vi.advanceTimersByTime(100);
    }
    expect(socket.send).toHaveBeenCalledTimes(count);
    expect(link.send({t:'send-message',text:'Hi',color:'red'})).toBe(true);
  }
  expect(local).toHaveBeenCalledTimes(31);
});

test('driver change during network loss keeps local display and recovers only the fresh source',async({onTestFinished})=>{
  vi.useFakeTimers({toFake:['performance','setInterval','clearInterval','setTimeout','clearTimeout']});
  onTestFinished(()=>vi.useRealTimers());
  const socket=()=>Object.assign(new EventEmitter(),{send:vi.fn(),close:vi.fn()});
  const first=socket(), second=socket(), state=vi.fn(), local=vi.fn(), receive=vi.fn();
  const link=cloudLink({dial:vi.fn().mockReturnValueOnce(first).mockReturnValue(second),
    local,receive,state,FrameBatcher,pack:x=>x,unpack:x=>x});
  onTestFinished(await link.connectCloud('pilot'));
  first.emit('message',{t:'ready',sourceId:'a'});
  link.publishLocal({t:'driving',driving:true,session:'race',driverName:'A'});
  first.emit('message',{t:'lease',sourceId:'a',sessionId:'race',epoch:1,seq:0});
  link.publishLocal({t:'status',onPitRoad:true,lap:15});
  first.emit('close',1006);
  expect(state).toHaveBeenLastCalledWith('connecting');
  link.publishLocal({t:'driving',driving:false});
  const claim={t:'driving',driving:true,session:'race',driverName:'B'};
  link.publishLocal(claim);
  link.publishLocal({t:'session',sessionId:'race',driverName:'B'});
  const status={t:'status',onPitRoad:false,lap:16};
  link.publishLocal(status);
  expect(local).toHaveBeenLastCalledWith(status);
  vi.advanceTimersByTime(1100);
  first.emit('message',{t:'snapshot',driverName:'A'});
  expect(receive).not.toHaveBeenCalled();
  second.emit('message',{t:'ready',sourceId:'b'});
  expect(second.send).toHaveBeenCalledWith(claim);
  const snapshot={t:'snapshot',driverName:'B'};
  second.emit('message',snapshot);
  expect(receive.mock.calls).toEqual([[snapshot]]);
  second.emit('message',{t:'lease',sourceId:'b',sessionId:'race',epoch:2,seq:0});
  vi.advanceTimersByTime(200);
  const frames=second.send.mock.calls.map(([m])=>m).filter(m=>m.epoch===2);
  expect(frames.flatMap(frame=>frame.payloads.map(bytes=>unpack(bytes)))).toEqual([
    {t:'session',sessionId:'race',driverName:'B'}, status,
  ]);
});
