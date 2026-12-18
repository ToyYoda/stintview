import { useMemo } from 'react';
import type { FeedState } from './feed.ts';
import { t } from './i18n.ts';

import { nearbyTurns, turns, spa, coursePath } from './endurance/corners';
import { spaPath, license } from './endurance/spa';

function sample(d: string) {
  if (!d) return null;
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength();
  if (!length) return null;
  const points = Array.from({ length: 720 }, (_, i) => path.getPointAtLength(length * i / 720));
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  const scale = 158 / Math.max(...points.map(p => Math.hypot(p.x - cx, p.y - cy)));
  return points.map(p => [(p.x - cx) * scale, (p.y - cy) * scale] as const);
}

export function Circuit({ state }: { state: FeedState }) {
  const { session, standings, status } = state;
  const demo = session?.sessionId === 'demo' && session.trackId === spa;
  const layout = session?.layoutName;
  const points = useMemo(() => {
    const id = session?.trackId;
    if (demo) return sample(spaPath);
    const path = coursePath(session?.headings ?? []);
    if (!id || !layout) return sample(path);
    const key = 'pitwall.course.v2.'+id+'.'+layout;
    try {
      if (path) localStorage.setItem(key,JSON.stringify(session?.headings));
      else {
        const saved = localStorage.getItem(key);
        if (saved && saved.length < 8192) return sample(coursePath(JSON.parse(saved)));
      }
    } catch { /* Storage is optional. */ }
    return sample(path);
  }, [demo,layout,session?.trackId,session?.headings]);
  const cars = (standings?.classes ?? []).flatMap(cls => cls.rows.flatMap(r =>
    !r.isTeam && r.lapDistPct != null && r.lapDistPct >= 0 && r.lapDistPct <= 1
      ? [{ pct: r.lapDistPct, id: r.carIdx, label: r.number, color: cls.color }] : []));
  const us = standings?.classes?.flatMap(c => c.rows).find(r => r.isTeam);
  const pct = (state.active?.driverName ? status?.lapDistPct : undefined) ?? us?.lapDistPct;
  if (pct != null && pct >= 0 && pct <= 1)
    cars.push({ pct, id: -1, label: us?.number ?? '●', color: '#ffda36' });
  const markers = (ring: boolean) => cars.map(c => {
    const a = 2 * Math.PI * c.pct;
    const [x,y] = ring ? [207 * Math.sin(a), -207 * Math.cos(a)] :
      points![Math.round(c.pct * points!.length) % points!.length]!;
    return <g key={c.id} transform={'translate(' + x + ' ' + y + ')'}>
      <circle r={c.id === -1 ? 14 : 11} fill={c.color} stroke="black" strokeWidth="2"/>
      <text y="4" fontSize="11" fill="black">{c.label}</text>
    </g>;
  });
  const pair = demo && pct != null && nearbyTurns(spa,pct,turns);
  return <>
    {pair && <div className="pw-turns">
      <span>{t('pw.previousTurn')} <b>{pair.last.number} · {pair.last.name}</b></span>
      <span>{t('pw.nextTurn')} <b>{pair.next.number} · {pair.next.name}</b></span>
    </div>}
    <svg className="pw-circuit" viewBox="-245 -245 490 490" textAnchor="middle" fontWeight="800">
    <circle r="207" fill="none" stroke="#647082" strokeWidth="1.5"/>
    <circle r="190" fill="none" stroke="#202937" strokeWidth="8"/>
    <circle r="190" fill="none" stroke="#429cff" strokeWidth="8" pathLength="100"
      strokeDasharray={Math.max(0, Math.min(100, (pct ?? 0)*100)) + ' 100'} transform="rotate(-90)"/>
    {Array.from({ length: 100 }, (_, i) => <line key={i} transform={'rotate(' + i*3.6 + ')'}
      y1="-213" y2={i%10 ? -218 : -226} stroke={i%10 ? '#46505e' : 'white'} strokeWidth={i%10 ? 1 : 2}/>)}
    <text y="-231" fontSize="12" fill="white">{t('pw.start')}</text>
    {points ? <>
      <polygon points={points.join(' ')} stroke="#edf2f7" fill="none" strokeWidth="5" strokeLinejoin="round"/>
      <rect x={points[0]![0]-3} y={points[0]![1]-9} width="6" height="18" fill="#ffda36"/>
      {markers(false)}
    </> : <text fill="white" fontSize="15">{t('pw.learning')}</text>}
    {markers(true)}
  </svg>{demo && <small className="pw-license" title={license}>© T. Bacinger · MIT</small>}</>;
}
