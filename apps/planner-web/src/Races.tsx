import React from 'react';
import type {Published} from './api';
import type {Translate} from './i18n';

const lang=()=>document.documentElement.lang||'de';
const day=(ms:number)=>new Date(ms).toLocaleDateString(lang(),{weekday:'short',day:'2-digit',month:'2-digit'});
const clock=(ms:number)=>new Date(ms).toLocaleTimeString(lang(),{hour:'2-digit',minute:'2-digit'});
const month=(ms:number)=>new Date(ms).toLocaleDateString(lang(),{month:'long',year:'numeric'});
const hours=(r:Published)=>r.durationSec%3600?(r.durationSec/3600).toFixed(1)+' h':r.durationSec/3600+' h';

/** Upcoming races of the shared list, one compact row per event in date order. Starts appear when an event is opened. */
export function Races({catalog,now,planned,chief,t,take,open}:{catalog:Published[];now:number;planned:Set<string>;chief:boolean;
  t:Translate;take:(slotId:string)=>void;open:(slotId:string)=>void}){
  const events=new Map<string,Published[]>();
  for(const r of [...catalog].sort((a,b)=>a.startMs-b.startMs))
    if(r.startMs+r.durationSec*1000>now)events.set(r.eventId,[...events.get(r.eventId)??[],r]);
  if(!events.size)return <p>{t('noRaces')}</p>;
  let heading='';
  return <div className="events">
    {[...events.values()].map(starts=>{
      const first=starts[0]!;
      const taken=starts.filter(r=>planned.has(r.slotId)).length;
      const label=month(first.startMs);
      const divider=label!==heading;
      heading=label;
      return <React.Fragment key={first.eventId}>
        {divider&&<h3 className="month">{label}</h3>}
        <details className="event" open={taken>0}>
          <summary>
            <span className="date">{day(first.startMs)}</span>
            <span className="what"><b>{first.seriesId}</b><small>{first.layout}</small></span>
            <span className="meta">{hours(first)} · {first.classes.join(' / ')}</span>
            <span className={taken?'badge on':'badge'}>{taken?taken+' '+t('inPlan'):starts.length+' '+t('starts')}</span>
          </summary>
          {starts.map(r=><div className="start" key={r.slotId}>
            <span>{day(r.startMs)} · {clock(r.startMs)}</span>
            {planned.has(r.slotId)?<button onClick={()=>open(r.slotId)}>{t('show')}</button>:
              chief&&<button className="primary" onClick={()=>take(r.slotId)}>{t('copy')}</button>}
          </div>)}
        </details>
      </React.Fragment>;
    })}
  </div>;
}
