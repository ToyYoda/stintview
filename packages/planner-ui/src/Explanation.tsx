import React from 'react';
import type {Candidate} from '../../planner/src/endurance/types';
import type {Explanation as Explained,ExplanationFactor} from '../../protocol/src/cloud';
import type {Translate} from './words';

const reasons={fuel:'reasonFuel',stint:'reasonStint',finish:'reasonFinish',repair:'reasonRepair',driver:'reasonDriver'} as const;

/** The AI view of one candidate. Only rank and factor codes come from the AI, every figure from the candidate. */
export function Explanation({explanation:e,candidate:c,total,t}:{explanation:Explained;candidate:Candidate;total:number;t:Translate}){
  const figure=(f:ExplanationFactor)=>{
    switch(f){
      case 'net':return t('net')+' '+(c.netSeconds>0?'+':'')+Math.round(c.netSeconds*10)/10+' s';
      case 'stops':return t('stops')+' '+c.stops;
      case 'rest':return t('rest')+' '+(c.rest/3600).toFixed(1)+' h';
      case 'threshold':return c.threshold===null?'':t('breakEven')+' '+c.threshold.toFixed(2);
      case 'consent':return t('aiConsent')+' '+c.consents.length;
      case 'conflict':return t('aiConflict')+' '+c.conflicts.length;
      default:return t(reasons[f]);
    }
  };
  return <p className="sv-explanation">{t('aiRank')} {e.rank}/{total} · {t('aiFactors')}: {e.factors.map(figure).filter(Boolean).join(', ')}</p>;
}
