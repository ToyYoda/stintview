import { Room, type Peer } from '@stintview/relay-core';
import { isTelemetry, unpack, type CloudFrame, type ServerMessage, type Telemetry } from '@stintview/protocol';
import type { Actor } from './auth';
import { account, tier, usage, type ExternalUsage, type Meter } from './budget';

/** `name`: what the team calls this person (profile), shown with their team messages. */
type Link = { id: number; sourceId: string; actor: Actor; name?: string };
export type Checkpoint = {
  meter?: Meter;
  room: ReturnType<Room['checkpoint']>;
  source?: Link;
  epoch: number;
  seq: number;
};

export class Relay {
  private meter?: Meter;

  count(now: number, inbound: boolean, otherUsage: ExternalUsage = {}) {
    this.meter = account(this.meter, now, inbound, !!this.source);
    return tier(usage(this.meter, otherUsage));
  }
  private now = 0;
  private room: Room;
  private peers = new Map<string, Peer>();
  private source?: Link;
  private seq = -1;
  epoch = 0;
  historyChanged = false;
  private observed?:{at:number;epoch:number;sample:import('../../../packages/protocol/src/cloud').RaceSample};
  raceChanged=false;
  verified(now:number){
    const sample=this.sample(now);
    return sample&&this.source?{sample,actor:this.source.actor}:undefined;
  }
  sample(now:number){
    const value=this.observed;
    return this.source&&value?.epoch===this.epoch&&now-value.at<10000?value.sample:undefined;
  }

  constructor(readonly teamId: string, saved?: Checkpoint) {
    this.room = new Room(teamId, () => this.now);
    if (saved) {
      this.meter = saved.meter;
      this.room.restore(saved.room);
      this.source = saved.source;
      this.epoch = saved.epoch;
      this.seq = saved.seq;
    }
  }

  save(): Checkpoint {
    return { room: this.room.checkpoint(), source: this.source, seq: this.seq, epoch: this.epoch, meter: this.meter };
  }

  attach(link: Link, send: (msg: ServerMessage) => void) {
    const peer = { id: link.id, memberName: link.name || link.actor.memberId, messages: true, send };
    this.peers.set(link.sourceId, peer);
    this.room.addOverlay(peer);
  }

  message(source: string, text: unknown, color: unknown, now: number) {
    this.now = now;
    return this.room.message(this.peers.get(source)!, text, color);
  }

  release(source: string, now: number, disconnect = false) {
    this.now = now;
    const peer = this.peers.get(source);
    if (this.source?.sourceId === source) {
      this.room.driving({ id:this.source.id, memberName:'', send() {} }, false, '', '');
      this.source = undefined;
    }
    if (disconnect && peer) {
      this.room.remove(peer.id);
      this.peers.delete(source);
    }
  }

  expire(now: number) {
    this.now = now;
    if (this.room.expire()) this.source = undefined;
  }

  claim(actor: Actor, sourceId: string, sessionId: string, nowMs: number, driverName = actor.memberId) {
    if (actor.teamId !== this.teamId || !sessionId) throw Error('invalid claim');
    this.expire(nowMs);
    const known = this.peers.get(sourceId);
    const peer = known ?? {
      id: this.source?.sourceId === sourceId ? this.source.id : this.epoch + 1, memberName:actor.memberId, send() {},
    };
    const { activeId, raceSession } = this.room.checkpoint();
    if (!this.source && activeId === peer.id && raceSession !== sessionId) {
      peer.send({ t: 'standby', reason: 'other-session' });
      return 'standby';
    }
    if (this.source?.sourceId === sourceId && raceSession !== sessionId)
      this.release(sourceId,nowMs);
    if (this.source && this.source.sourceId !== sourceId && this.source.id === peer.id) return 'standby';
    if (!this.room.driving(peer,true,driverName,sessionId)) return 'standby';
    if (this.source?.sourceId !== sourceId) {
      this.source = { actor, sourceId, id:peer.id, name:known?.memberName };
      this.epoch++;
      this.seq = -1;
    }
    return 'active';
  }

  receive(frame: CloudFrame, nowMs = Date.now()) {
    this.expire(nowMs);
    const source = this.source;
    if (!source || frame.version !== 1 || frame.epoch !== this.epoch || frame.sourceId !== source.sourceId ||
        frame.sessionId !== this.room.checkpoint().raceSession || !Number.isSafeInteger(frame.seq) ||
        frame.seq <= this.seq || !Array.isArray(frame.payloads) || !frame.payloads.length ||
        frame.payloads.length > 128) return false;
    const batch = frame.payloads.map(bytes => {
      if (!(bytes instanceof Uint8Array)) throw Error('invalid bytes');
      const msg = unpack<Telemetry>(bytes);
      if (!isTelemetry(msg) || (msg.t === 'session' && msg.sessionId !== frame.sessionId))
        throw Error('invalid payload');
      return msg;
    });
    this.historyChanged = batch.some(m => m.t === 'session' || m.t === 'fuel' || m.t === 'tyres');
    const peer = { id:source.id, memberName:source.name || source.actor.memberId, send() {} };
    this.raceChanged=false;
    for (const msg of batch) {
      this.room.telemetry(peer,msg);
      if(msg.t!=='status'||!msg.race)continue;
      const m=msg.race;
      if(m.session?.sessionId!==frame.sessionId||m.session.kind!=='Race'||m.road!==msg.onPitRoad||
         ![m.position,m.pace,m.lap,m.fuel].every(Number.isFinite)||m.position<0||m.position>1||
         ![m.road,m.repair,m.penalty].every(x=>typeof x==='boolean'))continue;
      const prev=this.sample(nowMs);
      this.raceChanged ||= !prev||prev.session.carIdx!==m.session.carIdx||prev.road!==m.road||
        prev.repair!==m.repair||prev.penalty!==m.penalty||
        prev.completed!==m.completed||prev.lap!==m.lap||Math.floor(nowMs/10000)!==Math.floor(this.observed!.at/10000);
      this.observed={at:nowMs,epoch:this.epoch,sample:m};
    }
    this.seq = frame.seq;
    return true;
  }
}
