/** Learn lap geometry without persisting raw samples. YawNorth is clockwise from north. */
const size=360;
function delta(a:number,b:number) { return Math.atan2(Math.sin(a-b),Math.cos(a-b)); }

export class Course {
  private bins=new Map<number,number>();
  private laps:number[][]=[];
  private prev?:number;
  private bad=false;
  private sent?:number[];
  private lastSent=-Infinity;
  headings?:number[];

  shouldPublish(t:number) {
    if(!this.headings || (this.sent===this.headings && t>=this.lastSent && t-this.lastSent<60))return false;
    this.sent=this.headings;
    this.lastSent=t;
    return true;
  }

  add(pct:number,yaw:number,valid=true) {
    // Rounding immediately past the timing line, as in FuelTracker. -1 is unavailable.
    if(pct<0 && pct>-.01)pct=0;
    if(!(pct>=0 && pct<1) || !Number.isFinite(yaw)){this.bad=true;return false}
    const prev=this.prev;
    this.prev=pct;
    let changed=false;
    if(prev!==undefined && prev>.97 && pct<.03){
      if(!this.bad && this.bins.size>=size*.96)changed=this.finish();
      this.bins.clear();
      this.bad=false;
    }else if(prev!==undefined && (pct<prev-.001 || pct>prev+.03))this.bad=true;
    if(!valid)this.bad=true;
    if(!this.bad)this.bins.set(Math.floor(pct*size),yaw);
    return changed;
  }

  private finish(){
    let x=0,y=0;
    const lap=Array.from({length:size},(_,i)=>{
      let j=i;
      while(!this.bins.has(j))j=(j+1)%size;
      const a=this.bins.get(j)!;
      x+=Math.sin(a);y+=Math.cos(a);
      return a;
    });
    if(Math.hypot(x,y)>size*.04 || lap.some((v,i)=>Math.abs(delta(v,lap[(i+1)%size]!))>1.2))return false;
    this.laps.push(lap);
    if(this.laps.length>5)this.laps.shift();
    const matches=this.laps.filter(row=>row.every((v,i)=>Math.abs(delta(v,lap[i]!))<.55));
    if(matches.length<2)return false;
    const mean=lap.map((_,i)=>Math.round(1000*Math.atan2(
      matches.reduce((v,row)=>v+Math.sin(row[i]!),0),
      matches.reduce((v,row)=>v+Math.cos(row[i]!),0))));
    if(this.headings?.every((v,i)=>v===mean[i]))return false;
    this.headings=mean;
    return true;
  }
}
