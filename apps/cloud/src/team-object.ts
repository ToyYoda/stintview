import {push} from './push';
import {acknowledge,inbox,outbox} from './outbox';
import { rosterRequest } from './entries';
import {exportRecords,forgetRecords} from './privacy';
import { decode, encode } from '@msgpack/msgpack';
import type { Actor, CloudFrame, DrivingState, SendMessage } from '@stintview/protocol';
import { ACTIVE_STALE_MS } from '@stintview/relay-core';
import type { CloudControl, CloudHint } from '../../../packages/protocol/src/cloud';
import { commands } from './commands';
import type {TeamStorage} from './team-schema';
import type {Command,EntryKey} from '../../../packages/protocol/src/cloud';
import { races } from './catalog';
import { authenticate, hash } from './auth';
import { raceRequest, type RaceSql } from './catalog';
import { members, type MemberEnv } from './members';
import { protocol, commitRemoval, liveTeam, type Removal } from './pilot';
import { currentStart } from './devices';
import { Relay, type Checkpoint } from './relay';

/** Paired desktops (Pitwall) act only on the active race, with the same commands as Web and phone except planning setup. */
export function deviceCommand(active:EntryKey|undefined,cmd:Command|null){
  return !!active&&active.slotId===cmd?.key?.slotId&&active.carEntryId===cmd.key.carEntryId&&active.eventId===cmd.key.eventId&&
    ['ask','answer','replan','strategy','race','checkIn','heartbeat','checkOut','spotter','release','correction'].includes(cmd.action?.type);
}

type Attachment = {
  planner?: boolean;
  tier?: 'full' | 'reduced' | 'control';
  actor: Actor; name?: string; deviceId: string; sourceId: string; id: number; carEntryId: string;
  epoch?: number; seq?: number; lastDataAt?: number; revoked?: boolean;
};
interface Socket {
  send(data: Uint8Array): void;
  close(code: number, reason: string): void;
  serializeAttachment(data: Attachment): void;
  deserializeAttachment(): Attachment;
}
declare const WebSocketPair: new () => [Socket, Socket];
interface TeamState {
  getWebSockets(tag?: string): Pick<Socket,'close'>[];
  acceptWebSocket?(socket: Socket, tags: string[]): void;
  blockConcurrencyWhile?<T>(fn: () => Promise<T>): Promise<T>;
  storage?: {
    sql?: RaceSql;
    get(key: string): Promise<Checkpoint | undefined>;
    put(key: string, value: Checkpoint): Promise<void>;
    getAlarm?():Promise<number|null>;
    setAlarm(at: number): Promise<void>;
  };
}

export class TeamObject {
  private relay!: Relay;
  /** The team this object belongs to, learned from the first team request and kept in storage. */
  private teamId?: string;
  private armed?: number;
  /** A read carried a race on. Its reminders need a new alarm. */
  private moved = false;
  private now() { return this.env?.now?.() ?? Date.now(); }

  constructor(private readonly state: TeamState, private readonly env?: MemberEnv) {
    if(state.storage?.sql&&state.blockConcurrencyWhile)state.blockConcurrencyWhile(async()=>{
      this.plans(); // initialise SQLite on cold start
      const next=this.jobs().next();
      if(Number.isFinite(next)){
        const armed=await state.storage!.getAlarm?.();
        if(armed==null||armed>next)await state.storage!.setAlarm(Math.ceil(next));
      }
    });
    if (env?.PILOT_CAR_ENTRY_ID && state.blockConcurrencyWhile) state.blockConcurrencyWhile(async () => {
      const stored: unknown = await state.storage!.get('team-id');
      this.teamId = typeof stored === 'string' ? stored : env.PILOT_TEAM_ID;
      if (liveTeam(env, this.teamId)) await this.restore(env, this.teamId!);
    });
  }

  private async restore(env: MemberEnv, teamId: string) {
    const state = this.state;
    {
      const saved = await state.storage!.get('relay:' + env.PILOT_CAR_ENTRY_ID);
      const sockets = (state.getWebSockets() as Socket[]).filter(s=>!s.deserializeAttachment()?.planner);
      let gap: Socket | undefined;
      const live = sockets.filter(socket => {
        const a = socket.deserializeAttachment();
        if (!a || a.revoked || a.carEntryId !== env.PILOT_CAR_ENTRY_ID || a.actor.teamId !== teamId) {
          socket.close(4003,'revoked');
          return false;
        }
        if (saved?.source?.sourceId === a.sourceId && a.epoch === saved.epoch) {
          if (a.seq !== saved.seq) gap = socket;
          saved.room.lastDataAt = Math.max(a.lastDataAt!, saved.room.lastDataAt);
        }
        return true;
      });
      // Keep Room's ten-second reservation even if the socket disappeared.
      // An uncertain lease needs a fresh driving claim and a new generation.
      if (saved?.source && !live.some(socket => {
        const a = socket.deserializeAttachment();
        return a.sourceId === saved.source!.sourceId && a.epoch === saved.epoch;
      })) {
        saved.source = undefined;
        saved.room.latest = saved.room.latest.filter(m => ['session','fuel','tyres'].includes(m.t));
      }
      if (gap && saved) {
        // Only these histories are written synchronously with their frames.
        // Never replay an older volatile reading over a newer display.
        saved.room.latest = saved.room.latest.filter(m => ['session','fuel','tyres'].includes(m.t));
        saved.seq = -1;
        saved.epoch++;
      }
      this.relay = new Relay(teamId, saved);
      this.relay.expire(this.now());
      for (const socket of live) {
        const a = socket.deserializeAttachment();
        const allowed = await env.DB.prepare(`SELECT 1 FROM devices JOIN members USING(userId)
          WHERE deviceId=? AND memberId=? AND teamId=? AND tokenHash IS NOT NULL`)
          .bind(a.deviceId,a.actor.memberId,a.actor.teamId).first();
        if (allowed) this.attach(socket, !gap);
        else this.disconnect(socket);
      }
      if (gap) {
        const current = this.relay.save();
        const a = gap.deserializeAttachment();
        if (current.source && current.room.raceSession && !a.revoked) {
          gap.serializeAttachment({...a, epoch: current.epoch, seq: -1});
          gap.send(encode({ t: 'lease', sourceId: a.sourceId, sessionId: current.room.raceSession,
            epoch: current.epoch, seq: 0, resync: true } satisfies CloudControl));
        } else {
          for (const socket of live) {
            if (!socket.deserializeAttachment().revoked) socket.send(encode(current.room.active));
          }
        }
        await this.persist();
      }
    }
  }

  private attach(socket: Socket, sendSnapshot = true) {
    this.relay.attach(socket.deserializeAttachment(), msg => {
      if (!sendSnapshot && msg.t === 'snapshot') return;
      try { socket.send(encode(msg)); } catch { /* close callback removes peer */ }
    });
  }

  private async persist() {
    await this.state.storage!.put('relay:' + this.env!.PILOT_CAR_ENTRY_ID, this.relay.save());
  }

  private disconnect(socket: Socket) {
    if (this.relay && !socket.deserializeAttachment().planner) {
      const a = socket.deserializeAttachment();
      socket.serializeAttachment({...a,revoked:true});
      this.relay.release(a.sourceId,this.now(),true);
    }
    socket.close(4003,'revoked');
  }

  private jobs(){return outbox(this.state.storage as unknown as TeamStorage)}

  private async arm(){
    const saved=this.relay?.save();
    const lease=saved?.source?saved.room.lastDataAt+ACTIVE_STALE_MS+1:Infinity;
    const at=Math.ceil(Math.min(lease,this.state.storage?.sql?this.jobs().next():Infinity));
    this.moved=false;
    // Setting an alarm is a billed write, so an unchanged one stays.
    if(!Number.isFinite(at)||at===this.armed)return;
    await this.state.storage!.setAlarm(at);
    this.armed=at;
  }

  // Hints name what changed, never its content. Browsers load only that part.
  private hint(data:CloudHint){
    for(const socket of this.state.getWebSockets('planner') as Socket[]){
      try{socket.send(new TextEncoder().encode(JSON.stringify(data)))}catch{/* reconnect loads a snapshot */}
    }
  }

  private changed(req:Request,res:Response){
    if(req.method==='POST'&&res.ok)this.hint({roster:true});
    return res;
  }

  private plans(){
    return commands(this.state.storage as unknown as TeamStorage,()=>this.now(),s=>{
      this.moved=true;
      this.hint({key:s.key,seq:s.seq});
    },()=>this.relay?.verified(this.now()));
  }

  private async planner(req:Request) {
    const env=this.env!;
    const actor=await authenticate(req,env);
    if(!actor)return new Response(null,{status:403});
    const url=new URL(req.url);
    const storage=this.state.storage as unknown as TeamStorage;
    races(env,storage.sql);
    const api=this.plans();
    if(req.method==='GET'&&url.pathname.endsWith('/stream')){
      if(req.headers.get('origin')!==env.ORIGIN||req.headers.get('upgrade')!=='websocket')
        return new Response(null,{status:403});
      const [client,socket]=new WebSocketPair();
      this.state.acceptWebSocket!(socket,['planner',actor.memberId]);
      socket.serializeAttachment({planner:true,actor} as Attachment);
      return new Response(null,{status:101,webSocket:client} as ResponseInit);
    }
    const headers={'cache-control':'no-store'};
    if(req.method==='POST'&&url.pathname.endsWith('/reminders')){
      const id=(await req.json().catch(()=>null))?.id;
      return new Response(null,{status:typeof id==='string'&&acknowledge(storage.sql,actor.memberId,id)?204:422});
    }
    if(req.method==='GET'&&url.pathname.endsWith('/reminders'))
      return Response.json(inbox(storage.sql,actor.memberId),{headers});
    if(req.method==='GET'&&url.pathname.endsWith('/active')){
      const live=await api.desktop(actor);
      if(this.moved)await this.arm();
      return Response.json(live,{headers});
    }
    if(req.method==='GET'&&url.pathname.endsWith('/snapshot')){
      const key=Object.fromEntries(url.searchParams) as EntryKey;
      if(actor.teamId!==key.teamId)return new Response(null,{status:403});
      try{
        const current=await api.snapshot(key);
        if(this.moved)await this.arm();
        return Response.json(current,{headers});
      }
      catch(e){if(e instanceof Response)return e;throw e}
    }
    if(req.method!=='POST'||!url.pathname.endsWith('/commands'))return new Response(null,{status:405});
    const cmd=await req.json().catch(()=>null) as Command;
    if(req.headers.has('authorization')){
      if(!deviceCommand(api.active()?.key,cmd))return new Response(null,{status:403});
    }
    const {results}=await env.DB.prepare('SELECT memberId FROM members WHERE teamId=?')
      .bind(actor.teamId).all<{memberId:string}>();
    const stats=cmd?.action?.type==='assign'?{results:[]}:await env.DB.prepare('SELECT training.* FROM training JOIN members USING(memberId) WHERE teamId=?')
      .bind(actor.teamId).all<import('../../../packages/planner/src/endurance/draft').Training>();
    const reply=await api.dispatch(actor,cmd,new Set(results.map(m=>m.memberId)),stats.results);
    if(!('error' in reply))await this.arm();
    const status='error' in reply?({conflict:409,expired:422,invalid:422,'consent-required':422,'race-active':422,forbidden:403})[reply.error]:200;
    return Response.json(reply,{status,headers});
  }

  async fetch(req: Request) {
    this.relay?.count(this.now(), false);
    const path = new URL(req.url).pathname;
    const team = /^\/api\/v1\/teams\/([^/]+)\//.exec(path)?.[1];
    if (team && !this.teamId && this.state.storage) {
      this.teamId = decodeURIComponent(team);
      await this.state.storage.put('team-id', this.teamId as unknown as Checkpoint);
    }
    if(path==='/export'&&req.method==='GET'){
      const sql=this.state.storage?.sql;
      return Response.json(sql?exportRecords(sql,this.now()):{plans:[]});
    }
    if(/^\/api\/v1\/teams\/[^/]+\/(commands|snapshot|reminders|stream|active)$/.test(path)&&
       (!path.endsWith('/stream')||new URL(req.url).searchParams.has('planner'))){
      // Plain reads must not hold up live telemetry. Everything that writes or opens a socket stays serialized.
      if(req.method==='GET'&&!path.endsWith('/stream'))return this.planner(req);
      return this.state.blockConcurrencyWhile!(()=>this.planner(req));
    }
    if (/^\/api\/v1\/teams\/[^/]+\/roster$/.test(path))
      return this.state.blockConcurrencyWhile!(() => rosterRequest(req,this.env!,this.state.storage!.sql!,this.plans().recheck).then(res=>this.changed(req,res)).finally(()=>this.arm()));
    if (/^\/api\/v1\/teams\/[^/]+\/races$/.test(path))
      return this.state.blockConcurrencyWhile!(() => raceRequest(req,this.env!,this.state.storage!.sql!).then(res=>this.changed(req,res)));
    if (req.method === 'GET' && this.env && liveTeam(this.env, this.teamId) && path === '/api/v1/teams/' + encodeURIComponent(this.teamId!) + '/stream')
      return this.state.blockConcurrencyWhile!(async () => {
        if (!this.relay) await this.restore(this.env!, this.teamId!);
        return this.upgrade(req,this.env!,this.teamId!);
      });
    if (req.method === 'POST' && path === '/remove') {
      const change = await req.json() as Removal;
      return this.state.blockConcurrencyWhile!(async () => {
        await commitRemoval(this.env!, change);
        for (const socket of this.state.getWebSockets() as Socket[]) {
          const {actor} = socket.deserializeAttachment();
          const affected = change.kind === 'erase' ? actor.userId === change.userId :
            change.kind === 'leave' ? actor.memberId === change.actor.memberId :
              actor.role === 'member' && actor.memberId === change.memberId;
          if (affected) this.disconnect(socket);
        }
        if(this.relay)await this.persist();
        return new Response(null, {status:204});
      });
    }
    if (req.method !== 'POST' || !['/revoke','/device'].includes(path))
      return new Response(null, {status:404});
    const id = await req.text();
    if (!id) return new Response(null, {status:400});
    const revoke = async () => {
      if (path === '/revoke' && this.state.storage?.sql) {
        const retained=await this.env!.DB.prepare('SELECT memberId FROM former_members WHERE memberId=? UNION SELECT memberId FROM bans WHERE memberId=?')
          .bind(id,id).first();
        const storage=this.state.storage as unknown as TeamStorage;
        storage.transactionSync(()=>{
          forgetRecords(storage.sql,id,!retained,()=>this.plans().recheck(id));
        });
        await this.arm();
      }
      if (path === '/device')
        await this.env!.DB.prepare('DELETE FROM devices WHERE deviceId=?').bind(id).run();
      for (const socket of this.state.getWebSockets(path === '/device' ? 'device:' + id : id) as Socket[]) {
        this.disconnect(socket);
      }
      if (this.relay) await this.persist();
      return new Response(null, {status:204});
    };
    return this.state.blockConcurrencyWhile ? this.state.blockConcurrencyWhile(revoke) : revoke();
  }

  private async upgrade(req: Request, env: MemberEnv, teamId: string) {
    const bearer = req.headers.get('authorization')?.match(/^Bearer (\S+)$/);
    if (!bearer) return new Response(null, {status:401});
    const row = await env.DB.prepare(`SELECT deviceId,userId,memberId,role,teamId,coalesce(nullif(p.displayName,''),n.name) AS name
      FROM devices JOIN members USING(userId) LEFT JOIN user_profiles p USING(userId) LEFT JOIN user_names n USING(userId)
      WHERE tokenHash=? AND teamId=?`)
      .bind(await hash(bearer[1]!), teamId).first<Actor & { deviceId:string; name:string|null }>();
    if (!row || !await members(env).authorize(row,teamId)) return new Response(null,{status:403});
    // A driver entered for a running start sends to that start's team only.
    const running = await currentStart(env, row.userId, this.now());
    if (running && running.teamId !== teamId) return new Response(null,{status:409});
    const {deviceId,name,...actor} = row;
    const [client,socket] = new WebSocketPair();
    const sourceId = crypto.randomUUID(), carEntryId = env.PILOT_CAR_ENTRY_ID!;
    this.state.acceptWebSocket!(socket,[actor.memberId,'device:' + deviceId]);
    socket.serializeAttachment({actor,...name?{name}:{},deviceId,sourceId,carEntryId,id:parseInt(sourceId.replaceAll('-','').slice(0,13),16)});
    socket.send(encode({t:'ready',sourceId,carEntryId} satisfies CloudControl));
    this.relay.expire(this.now());
    this.attach(socket);
    return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':protocol}} as ResponseInit);
  }

  async webSocketMessage(socket: Socket, bytes: ArrayBuffer | string) {
    const a = socket.deserializeAttachment();
    if (!a || a.planner || a.revoked || !this.teamId || a.actor.teamId !== this.teamId || a.carEntryId !== this.env?.PILOT_CAR_ENTRY_ID) return;
    const now = this.now();
    const counted = this.relay.count(now, true, {
      requests: Number(this.env?.PILOT_OTHER_REQUESTS),
      gbSeconds: Number(this.env?.PILOT_OTHER_GB_SECONDS),
      floor: Number(this.env?.PILOT_USAGE_FLOOR),
    });
    const tier = this.env?.SELF_HOSTED ? 'full' : counted;
    if (tier !== (a.tier ?? 'full')) {
      socket.send(encode({ t: 'tier', tier } satisfies CloudControl));
      a.tier = tier;
      socket.serializeAttachment(a);
    }
    const before = this.relay.epoch;
    let persist = false;
    try {
      if (typeof bytes === 'string' || bytes.byteLength > 262144) throw Error();
      const msg = decode(new Uint8Array(bytes)) as DrivingState | SendMessage | CloudFrame;
      if ('version' in msg) {
        if (msg.sourceId !== a.sourceId || !this.relay.receive(msg,now)) return;
        persist = this.relay.historyChanged;
        if(this.relay.raceChanged&&this.state.storage?.sql)
          this.plans().telemetry(a.actor,a.sourceId);
        a.seq = msg.seq;
        a.lastDataAt = now;
        socket.serializeAttachment(a);
      } else if (msg.t === 'driving' && typeof msg.driving === 'boolean' &&
                 typeof msg.session === 'string' && typeof msg.driverName === 'string') {
        if (!msg.driving) {
          persist = this.relay.save().source?.sourceId === a.sourceId;
          this.relay.release(a.sourceId,now);
        } else if (this.relay.claim(a.actor,a.sourceId,msg.session,now,msg.driverName) === 'active') {
          if (before !== this.relay.epoch) {
            a.epoch = this.relay.epoch;
            a.seq = -1;
            socket.send(encode({t:'lease',sourceId:a.sourceId,sessionId:msg.session,epoch:a.epoch,seq:0} satisfies CloudControl));
            persist = true;
          }
          a.lastDataAt = now;
          socket.serializeAttachment(a);
        }
      } else if (msg.t === 'send-message') {
        persist = !!this.relay.message(a.sourceId,msg.text,msg.color,now);
      } else throw Error();
    } catch {
      socket.close(4002,'protocol');
      return;
    }
    if (persist) await this.persist();
    if (before !== this.relay.epoch || this.relay.raceChanged&&this.state.storage?.sql) await this.arm();
  }

  async alarm() {
    if(this.relay){
      this.relay.count(this.now(), false);
      this.relay.expire(this.now());
      await this.persist();
    }
    this.armed=undefined;
    const sql=this.state.storage?.sql;
    if(sql)this.plans().refresh();
    const due=sql?await this.jobs().drain(this.now()):[];
    if(due.length)this.hint({inbox:true});
    await this.arm();
    if(sql&&this.env)for(const notice of due){
      await push(this.env).notify(notice,(member,status)=>{
        sql.exec('INSERT INTO receipts(id,member,status) SELECT id,?,? FROM notices WHERE id=? ON CONFLICT(id,member) DO UPDATE SET status=excluded.status',
          member,status,notice.id);
      },()=>this.jobs().current(notice,this.now())).catch(()=>{/* Inbox remains available. */});
    }
  }

  async webSocketClose(socket: Socket) {
    if (!this.relay || !socket.deserializeAttachment() || socket.deserializeAttachment().planner) return;
    this.relay.release(socket.deserializeAttachment().sourceId,this.now(),true);
    await this.persist();
  }

  webSocketError(socket: Socket) { return this.webSocketClose(socket); }
}
