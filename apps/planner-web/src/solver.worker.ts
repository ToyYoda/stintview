import {alternatives,solve,type RaceInput} from '@stintview/planner';

// One request per dedicated worker. Cancel from the owner with worker.terminate().
// With a version the worker compares alternatives to that saved version instead of solving.
self.onmessage=({data}:MessageEvent<{input:RaceInput;budgetMs?:number;version?:number}>)=>{
  self.postMessage(data.version===undefined?solve(data.input,data.budgetMs):alternatives(data.input,data.version));
};
