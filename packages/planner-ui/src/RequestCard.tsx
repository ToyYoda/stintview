import React from 'react';
import type {Takeover} from '../../protocol/src/cloud';
import type {Translate} from './words';

export function RequestCard({request:r,t,name,number,respond,clock}:{
  request:Takeover;t:Translate;name:string;number:number;clock:(ms:number)=>string;
  respond?: (accepted:boolean)=>void;
}){
  return <article>
    <strong>{name} · {t('stint')} {number} · {t(r.role)}</strong>
    <p>{clock(r.previous)} → {clock(r.start)} – {clock(r.end)}</p>
    <p>{t('arrive')} · {clock(r.arrival)} · {t('until')} {clock(r.expires)} ·
      {' '}v{r.version}/{r.inputRevision}/{r.forecastRevision}</p>
    {r.accepted!==undefined?<p>{t(r.accepted?'agreedEarly':'declinedEarly')}</p>:
      respond?<><button onClick={()=>respond(true)}>{t('agreeEarly')}</button>
        <button onClick={()=>respond(false)}>{t('declineEarly')}</button></>:<p>{t('pendingEarly')}</p>}
  </article>;
}
