import type {Explanation,ExplanationFactor} from '../../../packages/protocol/src/cloud';
import type {Candidate} from '../../../packages/planner/src/endurance/types';
import {authenticate} from './auth';
import type {Env} from './env';

/** Workers AI may only explain and weigh. Numbers, names and actions stay with the local calculation. */
export const MODEL='@cf/meta/llama-3.1-8b-instruct';
export const TIMEOUT=4000;
const MAX=10;
const reasons=['fuel','stint','finish','repair','driver'];
const factors:ExplanationFactor[]=['fuel','stint','finish','repair','driver','net','stops','rest','threshold','consent','conflict'];
type Messages={messages:{role:string;content:string}[];max_tokens?:number};
export type Ai={run(input:Messages):Promise<unknown>; wait?:(ms:number)=>Promise<void>};

const num=(v:unknown)=>typeof v==='number'&&Number.isFinite(v)?Math.round(v*10)/10:null;
const codes=['fair-share','unknown-laps','unchecked','overlap','max-drive','max-active','same-role','open-driver',
  'open-spotter','unavailable','ineligible','tank'];
const some=(v:unknown)=>Array.isArray(v)&&v.length>0;
const pseudonym=(n:number)=>n<26?String.fromCharCode(65+n):'P'+(n+1);

/** Allow-listed figures per candidate. Members become per-request letters, stints their position. */
export function prompt(candidates:readonly Candidate[],locale:'de'|'en'):Messages{
  const names=new Map<string,string>();
  const member=(id:unknown)=>{
    if(typeof id!=='string')return null;
    if(!names.has(id))names.set(id,pseudonym(names.size));
    return names.get(id)!;
  };
  const list=candidates.map((c,i)=>{
    const ids=Array.isArray(c.plan?.stints)?c.plan.stints.map(s=>s?.id):[];
    const stint=(id:unknown)=>{const n=ids.indexOf(id as string);return n<0?null:n+1};
    return {ref:String(i+1),reason:reasons.includes(c.reason)?c.reason:null,
      netSeconds:num(c.netSeconds),stops:num(c.stops),restHours:num(Number(c.rest)/3600),threshold:num(c.threshold),
      conflicts:(Array.isArray(c.conflicts)?c.conflicts.slice(0,MAX*2):[]).map(v=>({code:codes.includes(v?.code)?v.code:null,
        stint:stint(v?.stintId),member:member(v?.memberId)})),
      consents:(Array.isArray(c.consents)?c.consents.slice(0,MAX*2):[]).map(x=>({member:member(x?.memberId),stint:stint(x?.stintId),
        role:x?.role==='driver'||x?.role==='spotter'?x.role:null,minutesEarly:num((Number(x?.previous)-Number(x?.start))/60000)}))};
  });
  return {max_tokens:300,messages:[
    {role:'system',content:'You weigh precomputed endurance race strategy candidates for a team. Never compute or invent '+
      'numbers, names or actions. Reply with JSON only: {"explanations":[{"ref":"<ref>","factors":["<code>"]}]}, best candidate '+
      'first, at most 3 factors each. Codes: net (seconds gained, positive is faster), stops, rest (shortest longest rest), '+
      'threshold (break-even fuel-saving loss per lap), consent (needs agreement to an earlier duty), conflict (rule conflicts) '+
      'and the candidate\'s own reason (fuel, stint, finish, repair, driver).'},
    {role:'user',content:JSON.stringify({locale,candidates:list})}]};
}

function parse(result:unknown):unknown{
  const response=(result as {response?:unknown}|null)?.response;
  if(typeof response!=='string')return response;
  try{return JSON.parse(response)}catch{}
  const a=response.indexOf('{'),b=response.lastIndexOf('}');
  try{return a<0?undefined:JSON.parse(response.slice(a,b+1))}catch{return undefined}
}

/** Explains a candidate set once on request. Missing AI, errors, quota, timeout or an unfit answer give []. */
export async function explain(candidates:readonly Candidate[],locale:'de'|'en',ai?:Ai):Promise<Explanation[]>{
  if(!ai||!candidates.length)return [];
  const wait=ai.wait??(ms=>new Promise<void>(r=>setTimeout(r,ms)));
  let answer:unknown;
  try{answer=parse(await Promise.race([ai.run(prompt(candidates,locale)),wait(TIMEOUT).then(()=>undefined)]))}catch{return []}
  const items=(answer as {explanations?:unknown}|null)?.explanations;
  if(!Array.isArray(items))return [];
  const out:Explanation[]=[];
  for(const item of items){
    const ref=(item as {ref?:unknown}|null)?.ref;
    const c=typeof ref==='string'&&/^\d+$/.test(ref)?candidates[Number(ref)-1]:undefined;
    const raw=(item as {factors?:unknown}).factors;
    if(!c||out.some(e=>e.candidateId===c.id)||!Array.isArray(raw))continue;
    // A code must fit the candidate: its own reason, existing consents, conflicts or break-even.
    const fits=(f:ExplanationFactor)=>reasons.includes(f)?f===c.reason:f==='consent'?some(c.consents):
      f==='conflict'?some(c.conflicts):f==='threshold'?num(c.threshold)!==null:true;
    const list=[...new Set(raw.filter((f):f is ExplanationFactor=>factors.includes(f as ExplanationFactor)))].filter(fits).slice(0,3);
    if(list.length)out.push({candidateId:c.id,rank:out.length+1,factors:list});
  }
  return out;
}

/** POST /api/v1/teams/:teamId/explain: one call per request of a member, never writes to the team object. */
export async function explanation(req:Request,env:Env):Promise<Response>{
  if(!await authenticate(req,env))return new Response(null,{status:403});
  const data=await req.json().catch(()=>null) as {candidates?:unknown;locale?:unknown}|null;
  const list=data?.candidates;
  if(!Array.isArray(list)||list.length>MAX||(data?.locale!=='de'&&data?.locale!=='en')||
    !list.every(c=>typeof c?.id==='string'&&c.id.length<=256&&c.plan&&typeof c.plan==='object'))
    return new Response(null,{status:422});
  const ai=env.AI;
  return Response.json(await explain(list as Candidate[],data.locale,ai&&{run:input=>ai.run(MODEL,input)}),
    {headers:{'cache-control':'no-store'}});
}
