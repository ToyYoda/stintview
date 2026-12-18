type Car={car:string;race:string;version:number;stints:{start:number;driver:string;spotter:string}[]};
export const offlineView=(cars:Car[])=>({cars,checked:Date.now(),canConfirm:false as const});
export type View=ReturnType<typeof offlineView>;
const owner='planner-owner';
export function clearView(){
  localStorage.removeItem('planner-view:'+localStorage.getItem(owner));
  localStorage.removeItem(owner);
}
export function identify(user:string){
  if(localStorage.getItem(owner)!==user){clearView();localStorage.setItem(owner,user)}
}
export function saveView(user:string,cars:Car[]){
  if(localStorage.getItem(owner)!==user)return;
  try{localStorage.setItem('planner-view:'+user,JSON.stringify(offlineView(cars)))}catch{/* storage quota */}
}
export function readView():View|null{
  const user=localStorage.getItem(owner);
  return user?JSON.parse(localStorage.getItem('planner-view:'+user)??'null'):null;
}
