import {solve,type RaceInput} from '@stintview/planner';

// One request per dedicated worker. Cancel from the owner with worker.terminate().
self.onmessage=({data}:MessageEvent<{input:RaceInput;budgetMs?:number}>)=>{
  self.postMessage(solve(data.input,data.budgetMs));
};
