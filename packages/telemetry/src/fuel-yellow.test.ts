import {expect,it} from 'vitest';
import {FuelTracker} from './fuel';
it('marks a yellow lap separately from a stop and clears caution on the next lap',()=>{
  const tracker=new FuelTracker();
  for(let n=0;n<12;n++)tracker.feed({sessionTime:n,lap:1+Math.ceil(n/5),lapDistPct:((n+4)%5)/5,
    fuelLevel:80-n,onPitRoad:false,yellow:n===3});
  expect(tracker.laps.map(l=>[l.pit,!!l.yellow])).toEqual([[false,true],[false,false]]);
});
