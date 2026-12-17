// Synthetic ID only. The demo polygon starts on the timing line and proceeds
// clockwise (zero offset). Distances are fractions along that exact polygon.
export const spa = -7004;
export interface Turn { trackId:number; pct:number; number:string; name:string }
const turn = (pct:number, number:string, name:string):Turn => ({trackId:spa,pct,number,name});
export const turns = [
  turn(.035,'1','La Source'), turn(.138,'2–4','Eau Rouge / Raidillon'),
  turn(.332,'5–7','Les Combes'), turn(.435,'8','Bruxelles'),
  turn(.48,'9','No Name'), turn(.55,'10–11','Pouhon'),
  turn(.636,'12–13','Fagnes'), turn(.71,'14–15','Stavelot'),
  turn(.864,'16–17','Blanchimont'), turn(.946,'18–19','Bus Stop'),
];

export function nearbyTurns(trackId:number,pct:number,markers:Turn[]) {
  if (!(pct >= 0 && pct <= 1)) return null;
  const list = markers.filter(t=>t.trackId===trackId).sort((a,b)=>a.pct-b.pct);
  if (!list.length) return null;
  const i = list.findIndex(t=>t.pct > pct);
  return {last:list.at(i<=0 ? -1 : i-1)!, next:list[Math.max(0,i)]!};
}

export function coursePath(headings:number[]) {
  if (!Array.isArray(headings) || headings.length!==360 || !headings.every(Number.isFinite)) return '';
  let x=0,y=0;
  const points=headings.map(a=>{
    const p={x,y};
    x+=Math.sin(a/1000);
    y-=Math.cos(a/1000);
    return p;
  });
  if (Math.hypot(x,y)>36) return '';
  return 'M'+points.map((p,i)=>[p.x-x*i/360,p.y-y*i/360].join(' ')).join(' L')+' Z';
}
