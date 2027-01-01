/**
 * Cars by iRacing class: folder name (CarPath), name as iRacing shows it (CarScreenName) and, where known, the CarID.
 * Names and folders: iRacing "Filepath for active iRacing cars" (1.5.2026). CarIDs from session data of recordings.
 * litres: usable tank as a starting value; the BoP changes it, so the plan lets the team correct it.
 */
export type Car={path:string;name:string;id?:number;litres?:number};
const gt3:Car[]=[
  {path:'acuransxevo22gt3',name:'Acura NSX GT3 EVO 22'},
  {path:'amvantageevogt3',name:'Aston Martin Vantage GT3 EVO',id:206},
  {path:'audir8lmsevo2gt3',name:'Audi R8 LMS EVO II GT3'},
  {path:'bmwm4gt3',name:'BMW M4 GT3 EVO',id:132},
  {path:'chevyvettez06rgt3',name:'Chevrolet Corvette Z06 GT3.R',id:184},
  {path:'ferrari296gt3',name:'Ferrari 296 GT3',id:173},
  {path:'fordmustanggt3',name:'Ford Mustang GT3',id:185},
  {path:'lamborghinievogt3',name:'Lamborghini Huracán GT3 EVO'},
  {path:'lamborghinitemerariogt3',name:'Lamborghini Temerario GT3',id:220,litres:108},
  {path:'mclaren720sgt3',name:'McLaren 720S GT3 EVO',id:188},
  {path:'mercedesamgevogt3',name:'Mercedes-AMG GT3 2020',id:156},
  {path:'porsche992rgt3',name:'Porsche 911 GT3 R (992)',id:169},
];
export const classes:Record<string,{litres:number;cars:Car[]}>={
  GT3:{litres:100,cars:gt3},
  GTP:{litres:90,cars:[
    {path:'acuraarx06gtp',name:'Acura ARX-06 GTP'},{path:'bmwlmdh',name:'BMW M Hybrid V8'},
    {path:'cadillacvseriesgtp',name:'Cadillac V-Series.R GTP'},{path:'ferrari499p',name:'Ferrari 499P'},
    {path:'porsche963gtp',name:'Porsche 963 GTP'}]},
  LMP2:{litres:75,cars:[{path:'dallarap217',name:'Dallara P217'}]},
  LMP3:{litres:100,cars:[{path:'ligierjsp320',name:'Ligier JS P320'}]},
  GT4:{litres:100,cars:[
    {path:'amvantagegt4',name:'Aston Martin Vantage GT4'},{path:'bmwm4evogt4',name:'BMW M4 G82 GT4'},
    {path:'fordmustanggt4',name:'Ford Mustang GT4'},{path:'mclaren570sgt4',name:'McLaren 570S GT4'},
    {path:'mercedesamggt4',name:'Mercedes-AMG GT4'},{path:'porsche718gt4',name:'Porsche 718 Cayman GT4 Clubsport MR'}]},
  TCR:{litres:50,cars:[
    {path:'audirs3lms',name:'Audi RS3 LMS TCR'},{path:'hondacivictyper',name:'Honda Civic Type R TCR'},
    {path:'hyundaielantracn7',name:'Hyundai Elantra N TCR'},{path:'hyundaivelostern',name:'Hyundai Veloster N TCR'}]},
  Cup:{litres:100,cars:[{path:'porsche9922cup',name:'Porsche 911 Cup (992.2)'}]},
};
/** The cars allowed in a race with these classes, in class order. */
export const allowedCars=(raceClasses:string[])=>raceClasses.flatMap(c=>(classes[c]?.cars??[]).map(car=>({...car,cls:c})));
export function car(path:string|undefined){
  for(const [cls,{litres,cars}] of Object.entries(classes)){
    const found=cars.find(c=>c.path===path);
    if(found)return {...found,cls,litres:found.litres??litres};
  }
  return undefined;
}
/** Same key as the server: "Name – Config" (iRacing) and "Name · Config" (race list) match. */
export const trackKey=(name:string)=>name.toLowerCase().split(/\s+[–·-]\s+/).map(x=>x.trim()).filter(Boolean).join('|');
