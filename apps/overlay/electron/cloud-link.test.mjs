import { test, expect, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { FrameBatcher } from '../../../packages/relay-core/src';
import { cloudLink } from './cloud-link.cjs';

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
