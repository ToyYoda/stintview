type Car={car:string;race:string;version:number;stints:{start:number;driver:string;spotter:string}[]};
export const offlineView=(cars:Car[],teamId?:string)=>({cars,teamId,checked:Date.now(),canConfirm:false as const});
export type View=ReturnType<typeof offlineView>;
const owner='planner-owner';
export function clearView(){
  localStorage.removeItem('planner-view:'+localStorage.getItem(owner));
  localStorage.removeItem(owner);
  localStorage.removeItem('planner-teams');
}
export function identify(user:string,teams:string[]){
  if(localStorage.getItem(owner)!==user){clearView();localStorage.setItem(owner,user)}
  localStorage.setItem('planner-teams',JSON.stringify(teams));
  if(!readView())localStorage.removeItem('planner-view:'+user);
}
function allowed(teamId?:string){
  return !!teamId&&JSON.parse(localStorage.getItem('planner-teams')??'[]').includes(teamId);
}
export function saveView(user:string,cars:Car[],teamId:string){
  if(localStorage.getItem(owner)!==user||!allowed(teamId))return;
  try{localStorage.setItem('planner-view:'+user,JSON.stringify(offlineView(cars,teamId)))}catch{/* storage quota */}
}
export function readView():View|null{
  const user=localStorage.getItem(owner);
  const view=user?JSON.parse(localStorage.getItem('planner-view:'+user)??'null'):null;
  return allowed(view?.teamId)?view:null;
}
