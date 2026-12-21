import { usePitwallColumns } from './endurance/PitwallColumns';
import { DesktopLive } from './endurance/DesktopLive';
import { isPracticeOrQuali } from './feed';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { brandName } from './brand.ts';
import type { FeedState, InputBuffer } from './feed.ts';
import { t, useLang } from './i18n.ts';
import { Circuit } from './Circuit.tsx';
import { lapTime, standingCells, standingsColumns } from './widgets/StandingsWidget.tsx';
import './pitwall.css';

const time = (n?: number | null) => n && n > 0 ? lapTime(n) : '–:––.–––';
const clock = (n?: number | null) => n == null ? '–:––' :
  [Math.floor(n/3600), Math.floor(n/60)%60, Math.floor(n)%60].map(i => String(i).padStart(2,'0')).join(':');

function Board({ state }: { state: FeedState }) {
  const { standings, session, active } = state;
  const classes = standings?.classes ?? [];
  const groups = classes.length ? classes : [{
    name: '', color: '#ffda36', classId: -1, rows: standings?.rows ?? [],
  }];
  const own = useRef<HTMLTableRowElement>(null);
  const position = standings?.rows.find(r => r.isTeam)?.pos;
  useEffect(() => {
    const row = own.current;
    const scroller = row?.closest('.pw-scroll');
    if (!row || !scroller) return;
    const offset = row.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    if (offset < 2 * row.clientHeight || offset + row.clientHeight > scroller.clientHeight)
      scroller.scrollTop += offset - scroller.clientHeight / 2;
  }, [position, classes.length]);
  const best = standings?.mode === 'best';
  const [options] = usePitwallColumns();
  const {order,col} = standingsColumns(groups.flatMap(g=>g.rows),best,{...options,duel:false,lapping:false});
  const visible = order.filter(col);
  if (!visible.length) visible.push('name');
  return <fieldset className="pw-board">
    <legend>{t('pw.table')}</legend>
    <div className="pw-scroll standings">
      <table><thead><tr>{visible.map(c=><th key={c} className={'th-'+c} title={t('set.col.'+c)}>{t('st.col.'+c)}</th>)}</tr></thead>
      {groups.map(g => {
        const team = g.rows.find(r=>r.isTeam);
        const ours = (best ? team?.bestLap : team?.lastLap) ?? null;
        return <tbody key={g.classId}>
          {g.name && <tr><td className="pw-class" colSpan={visible.length} style={{color:g.color}}>{g.name} · {g.rows.length}</td></tr>}
          {g.rows.map(r=>{
            const cells = standingCells({...r,name:r.isTeam && active?.driverName || r.name},best,ours);
            // Class gaps are relative to the leader, not the team car.
            if (classes.length) cells.gap = <td key="gap">{r.lapsGap ? t('pw.down',{n:Math.abs(r.lapsGap)}) : r.gap?.toFixed(2) ?? '–'}</td>;
            return <tr ref={r.isTeam ? own : undefined} className={r.isTeam?'pw-own':''} key={r.carIdx}>
              {visible.map(c=>cells[c])}
            </tr>;
          })}
        </tbody>;
      })}
      </table>
      {!standings?.rows.length && active?.driverName && <p>{active.driverName} · {time(state.status?.lastLapTime)}</p>}
      {!standings && <p>{t('st.noData')}</p>}
      {!standings && session && <div className="pw-history">{[...(state.fuel?.laps ?? [])].reverse().map(l =>
        <div key={l.lap}>{t('clock.lap',{lap:l.lap})}<span>{time(l.lapTime)}</span><span>{l.used.toFixed(2)} {t('pw.volumeUnit')}</span></div>)}</div>}
    </div>
  </fieldset>;
}

function Telemetry({ inputs }: { inputs: InputBuffer }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => tick(n => n+1), 66);
    return () => clearInterval(id);
  }, []);
  const sample = inputs.samples.at(-1);
  const traces = [t('pw.gas'), t('pw.brake'), t('pw.steer')];
  const colors = ['#40ed93','#ff5065','#60baff'];
  return <fieldset className="pw-telemetry">
    <legend>{t('pw.data')}</legend>
    <div className="pw-stream">
      <div className="pw-speed"><strong>{sample ? Math.round(inputs.speed * 3.6) : '–'}</strong>{t('pw.speedUnit')}</div>
      <div className="pw-gear"><strong>{sample ? inputs.gear < 0 ? 'R' : inputs.gear || 'N' : '–'}</strong>{t('pw.gear')}</div>
      <svg viewBox="0 0 720 110" preserveAspectRatio="none">
        {Array.from({ length: 13 }, (_,i) => <path key={i} d={'M'+60*i+' 0v110'} stroke="#29303a"/>)}
        {[5,55,105].map(y => <path key={y} d={'M0 '+y+'h720'} stroke="#303541"/>)}
        {[1,2,0].map((k,i) => <polyline key={k} stroke={colors[i]} strokeWidth="2.5" vectorEffect="non-scaling-stroke" fill="none"
          points={inputs.samples.map((s,j) => [720 - 2*(inputs.samples.length-1-j),
            k === 0 ? 55 + 50*s[0]/inputs.steerMax : 105 - 100*s[k]!].join(',')).join(' ')}/>)}
      </svg>
      <div className="pw-controls">{traces.map((label,i) => {
        const val = sample ? i === 2 ? sample[0]*180/Math.PI : sample[i+1]!*100 : 0;
        return <div key={label} style={{color:colors[i]}}><b>{label}</b>
          <span><i style={{width:Math.min(100,Math.abs(val)/(i===2 ? inputs.steerMax*1.8/Math.PI : 1))+'%'}}/></span>
          {sample ? Math.round(val)+(i===2 ? '°' : '%') : '–'}</div>;
      })}</div>
    </div>
  </fieldset>;
}

export function PitWall({ state, inputs, messages }: { state: FeedState; inputs: InputBuffer; messages: ReactNode }) {
  const { session, active, standings } = state;
  const status = active?.driverName ? state.status : null;
  const fuel = active?.driverName ? state.fuel : null;
  const lang = useLang();
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    document.title = brandName + ' · ' + t('pw.title');
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [lang]);
  const age = Math.floor((now-state.lastData)/1000);
  const driver = active?.driverName;
  const us = standings?.rows.find(r => r.isTeam);
  const laps = (fuel?.laps ?? []).filter(l => !l.pit && !l.yellow && l.used > 0 && l.lapTime > 0);
  const avg = laps.slice(-5).reduce((sum,l) => sum+l.used,0) / Math.min(5,laps.length);
  const weather = state.weather?.now;
  const remain = status?.timeRemain ?? standings?.clock?.timeRemain;
  const best = status?.bestLapTime && status.bestLapTime > 0 ? status.bestLapTime :
    us?.bestLap ?? (laps.length ? Math.min(...laps.map(l => l.lapTime)) : null);
  const tank = status?.usableTank || fuel?.tankCapacity;
  return <main className="pw">
    <header>
      <em>{brandName} <b>{t('pw.title')}</b></em>
      {session?.sessionId === 'demo' && <b className="pw-alert">{t('pw.demo')}</b>}
      <strong>{driver || t('pw.wait')}</strong><span>{session?.car}</span>
      {state.lastData > 0 && age > 3 && <b className="pw-alert">{t('header.dataAge',{s:age})}</b>}
      <small>{t('pw.full')} · F11</small>
    </header>
    {session && !isPracticeOrQuali(state) && <DesktopLive lang={lang}/>}
    <fieldset className="pw-track">
      <legend>{t('pw.map')}</legend>
      <div className="pw-trackhead"><strong>{session?.track}</strong><b>{clock(weather?.timeOfDay)}</b></div>
      <Circuit state={state}/>
      <div className="pw-trackfoot"><span>{t('clock.lap',{lap:status?.lap ?? standings?.clock?.lap ?? '–'})}</span>
        <b>{status && status.lapDistPct >= 0 ? (status.lapDistPct*100).toFixed(1)+'%' : '–'}</b></div>
    </fieldset>
    <aside>
      <fieldset className="pw-times"><legend>{t('pw.times')}</legend>
        <div><strong>{time(status?.currentLapTime)}</strong>{t('pw.current')}</div>
        <div><strong>{time(us?.lastLap ?? (status?.lastLapTime && status.lastLapTime > 0 ? status.lastLapTime : fuel?.laps.at(-1)?.lapTime))}</strong>{t('pw.last')}</div>
        <div><strong>{time(best)}</strong>{t('st.col.best')}</div>
      </fieldset>
      <fieldset className="pw-fuel"><legend>{t('fuel.title')}</legend>
        <strong>{status?.fuelLevel.toFixed(1) ?? '–'} {t('pw.volumeUnit')}</strong>
        <div className="pw-bar"><i style={{width:status && tank ? Math.min(100,100*status.fuelLevel/tank)+'%' : '0%'}}/></div>
        <div>{t('pw.avg')}<b>{avg > 0 ? avg.toFixed(2)+' '+t('pw.volumeUnit') : '–'}</b></div>
        <div>{t('pw.range')}<b>{avg > 0 && status ? (status.fuelLevel/avg).toFixed(1)+' '+t('pw.laps') : '–'}</b></div>
      </fieldset>
      <fieldset className="pw-weather"><legend>{t('set.panel.weather')}</legend>
        <div>{t('pw.air')}<b>{weather ? weather.airTemp.toFixed(1)+'°C' : '–'}</b></div>
        <div>{t('pw.track')}<b>{weather ? weather.trackTemp.toFixed(1)+'°C' : '–'}</b></div>
        <div>{t('pw.left')}<b>{clock(remain)}</b></div>
      </fieldset>
    </aside>
    <Telemetry inputs={inputs}/>
    <Board state={state}/>
    <div className="pw-messages">{messages}</div>
  </main>;
}
