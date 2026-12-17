import type {Command,Reply,Snapshot} from '../../../../packages/protocol/src/cloud';
import type {Roster} from '../../../planner-web/src/api';

export type LiveData={roster:Roster;active:{snapshot:Snapshot;fairShare:boolean}[]};
type Bridge={endurance:{():Promise<LiveData|null>;(c:Command):Promise<Reply>}};
const bridge=()=>window.stintview as unknown as Bridge;
export const readLive=()=>bridge().endurance();
export const sendLive=(command:Command)=>bridge().endurance(command);
