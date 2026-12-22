import {expect,test} from 'vitest';
import { aggregates } from './cloud-stats';
test('explicit consent and time boundary, deduplicated local imports, no raw laps; only the public layout name goes along',()=>{
  const lap = {track:1,car:2,trackName:'Brands Hatch Circuit – Grand Prix',carName:'private',at:10,id:'private',time:100,
    fuel:0,tank:100,src:'ibt',session:'practice',wet:false} as const;
  expect(aggregates([lap],undefined)).toEqual([]);
  expect(aggregates([lap],10)).toEqual([]);
  expect(aggregates([lap,{...lap,id:'copy'},{...lap,at:20,wet:true}],1)).toEqual([
    {track:1,trackName:'Brands Hatch Circuit – Grand Prix',car:2,pace:100,litresPerLap:null,samples:1,source:'ibt',at:10}]);
});
