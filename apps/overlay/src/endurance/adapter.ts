import type {Command,Reply} from '../../../../packages/protocol/src/cloud';
import type {LiveProps} from '../../../../packages/planner-ui/src/LivePlan';

export type LiveData=Omit<LiveProps,'t'|'send'>;
type Bridge={endurance:{():Promise<LiveData|null>;(c:Command):Promise<Reply>}};
const bridge=()=>window.stintview as unknown as Bridge;
export const readLive=()=>bridge().endurance();
export const sendLive=(command:Command)=>bridge().endurance(command);
