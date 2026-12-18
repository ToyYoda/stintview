// Local acceptance only. No Cloudflare credentials, network imports, or persistent team storage.
// Run node scripts/acceptance.cjs after building apps/planner-web. Stop with Ctrl+C.
const fs=require('fs'),path=require('path'),crypto=require('crypto');
process.chdir(path.resolve(__dirname,".."));
const root=process.cwd(),from=require('module').createRequire(path.resolve('apps/cloud/package.json'));
const {Miniflare}=from('miniflare'),{build}=from('esbuild');
const port=Number(process.argv[2]||19850);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('port');
const addr='http://127.0.0.1:'+port,assets=path.resolve('apps/planner-web/dist');
if(!fs.existsSync(path.join(assets,'index.html')))throw Error('Build apps/planner-web first');
let mf;
(async()=>{
const source=await build({stdin:{contents:`import {fetch as handle} from './apps/cloud/src/index.ts'; export {TeamObject} from './apps/cloud/src/index.ts';
export default {fetch(req,env){const url=new URL(req.url);
if(url.origin!==env.ORIGIN)return new Response(null,{status:403});
if(url.pathname.startsWith('/api/v1/auth/')||url.pathname.endsWith('/push'))return new Response(null,{status:404});
if(url.pathname==='/test' && /^[0-5]$/.test(url.searchParams.get('user')||'')){
  return new Response(null,{status:303,headers:{location:'/', 'set-cookie':'pilot='+url.searchParams.get('user')+'; HttpOnly; SameSite=Strict; Path=/'}});
}
if(!url.pathname.startsWith('/api/')) return env.FRONT.fetch(req);
let r=new Request(req); const cookies=r.headers.get('cookie')||'';
const id=cookies.match(/(?:^|; *)(?:pilot=|__Host-session=t)([0-5])(?:;|$)/)?.[1]||'0';
r.headers.set('cookie','__Host-session=t'+id);return handle(r,env)}}`,resolveDir:root},bundle:true,format:'esm',write:false});
mf=new Miniflare({modules:true,script:source.outputFiles[0].text,host:'127.0.0.1',port,compatibilityDate:'2026-05-01',bindings:{ORIGIN:addr,ADMIN_DISCORD_ID:'100'},d1Databases:['DB'],durableObjects:{TEAMS:{className:'TeamObject',useSQLite:true}},serviceBindings:{FRONT:async req=>{
 const p=new URL(req.url).pathname,file=path.resolve(assets,'.'+(p==='/'?'/index.html':p));if(!file.startsWith(assets+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return new Response(null,{status:404});
 return new Response(fs.readFileSync(file),{headers:{'content-type':({js:'application/javascript',css:'text/css',html:'text/html',svg:'image/svg+xml',webmanifest:'application/manifest+json',webp:'image/webp'})[file.split('.').pop()]||'image/png','content-security-policy':"default-src 'self'; frame-ancestors 'none'; base-uri 'none'"}})
}}});
const db=await mf.getD1Database('DB'),run=(q,...args)=>db.prepare(q).bind(...args).run();
for(const f of fs.readdirSync('apps/cloud/migrations').filter(x=>x.endsWith('.sql')).sort())for(const s of fs.readFileSync('apps/cloud/migrations/'+f,'utf8').split(';').filter(x=>x.trim()))await run(s);
await run("INSERT INTO teams VALUES ('a','Outcast Test')");
async function api(url,body,i=0){
 const res=await mf.dispatchFetch(addr+'/api/v1/'+url,{headers:{origin:addr,cookie:'__Host-session=t'+i,'x-csrf-token':'csrf','content-type':'application/json'},method:body?'POST':'GET',body:JSON.stringify(body)});
 if(!res.ok)throw Error(url+' '+res.status+' '+await res.text());return res.status===204?null:res.json();
}
for(let i=0;i<6;i++){
 await run('INSERT INTO users VALUES (?,?)','u'+i,String(100+i));
 await run('INSERT INTO members VALUES (?,?,?,?)','m'+i,'a','u'+i,i?'member':'chief');
 await run('INSERT INTO sessions VALUES (?,?,?,?)',crypto.createHash('sha256').update('t'+i).digest('hex'),'u'+i,'csrf',Date.now()+36*3600000)
}
const startMs=Date.now()+15*60000; const stamp=n=>new Date(startMs+n).toISOString().slice(0,16)+'+00:00';await api('catalog/publish',[{...require(path.resolve('docs/fixtures/planner-demo.json'))[0],startMs}]);
const [{slotId}]=await api('catalog'),key=await api('teams/a/races',{slotId});
for(const [i,displayName] of ['Alex','Blair','Charlie','Dani','Eli','Finn'].entries()){
 await api('teams/a/roster',{type:'profile',displayName,maxDrive:2,maxActive:3},i);
 await api('teams/a/roster',{type:'register',slotId,zone:'UTC',windows:[[stamp(-7200000),stamp(93600000)]],spotterOnly:false},i);
 const {version,inputRevision}=await api('teams/a/snapshot?'+new URLSearchParams(key));
 await api('teams/a/commands',{key,baseVersion:version,inputRevision,commandId:crypto.randomUUID(),action:{type:'assign',memberId:'m'+i}});
}
const {version,inputRevision}=await api('teams/a/snapshot?'+new URLSearchParams(key));
const registered=Array.from({length:6},(_,i)=>'m'+i);
const settings={track:0,car:0,usableLitres:100,reserve:1,manualMinutes:60,pitSeconds:75,registered,
 drivers:registered.map(memberId=>({memberId,pace:141.35,litresPerLap:3.4}))};
// 29 laps per full stint, 20 pit stops plus the race-ending stint.
const stints=Array.from({length:21},(_,i)=>({id:'s'+i,driverId:registered[i%6],spotterId:registered[(i+1)%6]}));
const saved=await api('teams/a/commands',{key,baseVersion:version,inputRevision,commandId:crypto.randomUUID(),action:{type:'save',draft:{settings,stints}}});
if(saved.plan.stints.length!==21)throw Error('Expected 21 stints');
console.log('READY',addr);
process.on('SIGINT',async()=>{await mf.dispose();process.exit()});
})().catch(async e=>{console.error(e);await mf?.dispose();process.exit(1)})
