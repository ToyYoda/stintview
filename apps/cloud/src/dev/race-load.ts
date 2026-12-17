import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { FrameBatcher } from '@stintview/relay-core';
import { encode, decode } from '@msgpack/msgpack';
import { TeamObject } from '../team-object';
import type { Checkpoint } from '../relay';
import type { MemberEnv } from '../members';
import { budget } from '../budget';

const { cloudLink } = createRequire(import.meta.url)('../../../overlay/electron/cloud-link.cjs');
const hours = Number(process.argv[process.argv.indexOf('--hours') + 1]);
if (!(hours > 0 && hours <= 24)) throw Error('Use --hours 1..24');

let ms = Date.UTC(2026, 11, 17), alarmAt = Infinity, alarms = 0, alarmSchedules = 0, writes = 0, recovered = 0;
let packets = 0, frames = 0, inputs = 0, failures = 0, tick: () => void;
let saved: Checkpoint | undefined, init: Promise<unknown> | undefined;
const attachment = { actor:{ teamId:'a', memberId:'m', userId:'u', role:'member' as const },
  id:1, deviceId:'d', sourceId:'s', carEntryId:'car' };
const queue: Uint8Array[] = [];
const client = Object.assign(new EventEmitter(), {
  send(data: Uint8Array) { queue.push(data); },
  close() { failures++; },
});
const server = {
  serializeAttachment(data: typeof attachment) { Object.assign(attachment,data); },
  deserializeAttachment: () => ({...attachment}),
  send(data: Uint8Array) { client.emit('message', data); },
  close() { failures++; },
};
const env = { PILOT_TEAM_ID:'a', PILOT_CAR_ENTRY_ID:'car', now:()=>ms,
  DB:{prepare:()=>({bind:()=>({first:async()=>({ok:true})})})},
} as unknown as MemberEnv;
const state = {
  getWebSockets:()=>[server],
  blockConcurrencyWhile<T>(fn:()=>Promise<T>) { const result=fn(); init=result; return result; },
  storage:{
    get:async()=>structuredClone(saved),
    put:async(_:string,value:Checkpoint)=>{ saved=structuredClone(value); writes++; },
    setAlarm:async(at:number)=>{ alarmAt=at; alarmSchedules++; },
  },
};
const changes: unknown[] = [];
const link = cloudLink({ dial:()=>client, FrameBatcher, pack:encode, unpack:(data:Uint8Array)=>{
  const msg = decode(data) as { t:string; resync?:boolean };
  if (msg.resync) recovered++;
  if (msg.t === 'tier') changes.push({ms,...msg});
  return msg;
}, now:()=>ms, schedule:(fn:()=>void)=>{ tick=fn; }, local(){}, state(){},
  receive(msg:{t:string}) { if (msg.t === 'inputs') inputs++; },
});
await link.connectCloud('a');
let team = new TeamObject(state, env);
await init;
server.send(encode({ t:'ready', sourceId:'s', carEntryId:'car' }));
const cpu = process.cpuUsage(), latency: number[] = [];
const ticks = Math.round(hours * 36000);
for (let i=0; i<ticks; i++) {
  if (i === Math.floor(ticks/2)+3) {
    team = new TeamObject(state,env);
    await init;
  }
  if (i%20 === 0) link.publishLocal({ t:'driving', driving:true, session:'race', driverName:'Driver' });
  if (i%10 === 0) link.publishLocal({ t:'standings', mode:'race', sessionTime:i/10, rows:[] });
  link.publishLocal({ t:'inputs', st:i/10, dt:1/30, samples:Array(3).fill([1,0,0,1]), steerMax:1, speed:10, gear:1 });
  ms += 100;
  tick!();
  while (queue.length) {
    const packet = queue.shift()!;
    packets++;
    if ('version' in (decode(packet) as object)) frames++;
    const start = performance.now();
    await team.webSocketMessage(server, packet.slice().buffer as ArrayBuffer);
    latency.push(performance.now()-start);
  }
  if (ms >= alarmAt) {
    alarms++;
    alarmAt = Infinity;
    await team.alarm();
  }
}
const elapsed = process.cpuUsage(cpu);
latency.sort((a,b)=>a-b);
console.log({hours, packets, frames, inputs, alarms, alarmSchedules, checkpointWrites:writes, totalWrites:writes+alarmSchedules, recovered, failures, changes,
  cpuMs:(elapsed.user+elapsed.system)/1000, p95LocalMs:latency[Math.floor(latency.length*.95)],
  model:{ ...budget(packets,hours*3600), additionalRequests:alarms+1 }});
if (failures || inputs !== frames || (hours === 24 && recovered !== 1)) process.exitCode = 1;
