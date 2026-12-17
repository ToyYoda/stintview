import type {RaceSample} from '../../../packages/protocol/src/cloud';
import type {Frame} from './irsdk/layout.ts';
import type {SessionMeta} from './session.ts';

export function raceSample(m:SessionMeta|null,f:Frame):RaceSample|undefined {
  if(!m||m.sessionTypes[f.num('SessionNum')]!=='Race'||!f.has('OnPitRoad')||!f.bool('IsOnTrack'))return;
  return {session:{sessionId:m.sessionId,carIdx:m.carIdx,track:m.trackId,car:m.carId,kind:'Race'},
    position:f.num('LapDistPct'),pace:f.has('LapLastLapTime')?f.num('LapLastLapTime'):0,
    completed:f.has('LapCompleted')?f.num('LapCompleted'):undefined,
    lap:f.num('Lap'),fuel:f.num('FuelLevel'),road:f.bool('OnPitRoad'),
    repair:f.has('PitRepairLeft')&&f.num('PitRepairLeft')>0,
    penalty:!!(f.num('SessionFlags')&0x10000)};
}
