// Run after vite build and bundle.mjs: electron scripts/demo-pitwall.cjs
// Standalone renderer with a synthetic local feed. No recorder, relay or user settings.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
app.setPath('userData', fs.mkdtempSync(path.join(app.getPath('temp'), 'stintview-demo-')));
const { PRELOAD, loadRoute } = require('../electron/renderer.cjs');
const feed = require('../electron/feed.cjs');
feed.init({ loadConfig: () => null });
const send = feed.onLocalTelemetry;
const names = ['L. Weiss','N. Santos','A. Becker','T. King','M. Vogel','J. Costa','Outcast Endurance','K. Wolf','S. Clark','D. Kato','B. Braun','V. Singh','R. Petit','A. Hill','S. Berg','F. Braun','B. Cole','Y. Ito','A. Diaz','E. Ford','T. Hansen','C. Müller','K. Dale','E. Rossi'];
const driverName = names[6];
const practice = process.argv.includes('--practice');
const linked = !practice && process.argv.includes('--linked');
const lap = 144;
const key = {teamId:'demo',eventId:'spa',slotId:'demo',carEntryId:'42'};
const binding = {key,session:{sessionId:'demo',carIdx:6,track:-7004,car:42,kind:'Race'}};
const stints = [0,1,2].map(i=>({id:String(i),driverId:String(i),spotterId:String((i+1)%3),
  from:Date.now()+i*3600000,to:Date.now()+(i+1)*3600000}));
// Read-only synthetic race. No command leaves the demo process.
ipcMain.handle('cloud:endurance',(_,command)=>command ? {error:'forbidden'} : !linked ? null : ({
  actor:{memberId:'observer',role:'member'},assigned:['0','1','2'],fairShare:false,
  people:stints.map(({id})=>({id,name:names[Number(id)+6]})),
  snapshot:{key,version:1,inputRevision:1,forecastRevision:1,
    serverMs:Date.now(),live:true,events:[],plan:{stints},
    forecast:{starts:stints.map(s=>s.from),stints:stints.map(s=>({id:s.id,startMs:s.from,endMs:s.to,laps:25}))},
    race:{binding,index:0,startMs:stints[0].from,pitSeconds:0,finishMs:stints[2].to,stops:[]}}
}));
const start = Date.now();
function frame(offset = 0) {
  const elapsed = (Date.now()-start)/1000 + 84 + offset;
  const pct = elapsed/lap % 1;
  const rows = names.map((name,i) => ({
    name, number: String(i === 6 ? 42 : 3*i+1), carIdx:i, pos:i+1, isTeam:i===6,
    bestLap:142+i*.18,tyreLaps:i+1,classColor:"#f87ba6",lastLap:143.624+i*.185+Math.sin(i)*.45, gap:i*2.176,
    lapDistPct:(pct+1+(6-i)*2.176/lap)%1,
  }));
  const sessionTime = 1400+elapsed;
  if (!offset) send({t:'standings',mode:practice?'best':'race',sessionTime,rows,classes:[{name:'GT3',classId:1,color:'#f87ba6',rows}]});
  if (!offset) send({t:'status',sessionTime,lap:17+Math.floor(elapsed/lap),lapDistPct:pct,
    fuelLevel:53.8-pct*2.45,usableTank:100,currentLapTime:pct*lap,bestLapTime:143.907,timeRemain:5400-elapsed});
  if (!offset) send({t:'weather',now:{timeOfDay:34920+elapsed,airTemp:18.5,trackTemp:24.7}});
  const speed = 155+55*Math.sin(elapsed*.95);
  send({t:'inputs',st:sessionTime,dt:1/30,speed:speed/3.6,gear:Math.floor(speed/45)+1,steerMax:4,
    samples:[0,1,2].map(j=>{
      const s=elapsed+j/30;
      return [1.4*Math.sin(s*1.6),Math.max(0,Math.min(1,2*Math.cos(s*.95)+.5)),Math.max(0,-Math.cos(s*.95)*1.5-.62),0];
    })});
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({width:1400,height:840,backgroundColor:'#030405',
    webPreferences:{preload:PRELOAD,sandbox:true,contextIsolation:true}});
  win.setMenu(null);
  win.webContents.on('before-input-event',(_,e)=>{
    if (e.type==='keyDown' && !e.isAutoRepeat && ['Escape','F11'].includes(e.key)) win.setFullScreen(e.key==='F11' && !win.isFullScreen());
  });
  send({t:'session',track:'Spa-Francorchamps · GP',trackId:-7004,car:'Lamborghini Temerario GT3',sessionId:'demo',sessionType:practice?'Practice':'Race',driverName});
  send({t:'driving',driving:true,driverName});
  send({t:'fuel',tankCapacity:100,laps:[2.41,2.52,2.42,2.45].map((used,i)=>({lap:i+13,used,lapTime:lap,pit:false}))});
  frame();
  await loadRoute(win,'/pitwall');
  for (let i=120;i>0;i--) frame(-i/10);
  const timer = setInterval(frame,100);
  win.on('closed',()=>clearInterval(timer));
  if (process.env.PITWALL_SCREENSHOT) setTimeout(async ()=>{
    fs.writeFileSync(process.env.PITWALL_SCREENSHOT,(await win.webContents.capturePage()).toPNG());
  },2000);
});
