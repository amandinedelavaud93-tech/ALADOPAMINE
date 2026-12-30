import {createHash,timingSafeEqual} from 'node:crypto';
import {decode,pack} from './_fit84.js';
import {matchSegment} from '../segments/_gps-matcher-v966.js';
const hash=x=>createHash('sha256').update(x).digest('hex');
const fail=code=>{throw Error(code)};
const finite=(x,a,b)=>Number.isFinite(x)&&x>=a&&x<=b?x:null;
export function checkURL(s){
 if(typeof s!=='string'||s.length>4096||!s.startsWith('https://apis.garmin.com/wellness-api/rest/activityFile?'))fail('address');
 const u=new URL(s);
 if(u.hash||[...u.searchParams].length!==2||!u.searchParams.get('id')||!u.searchParams.get('token'))fail('address');
 return s
}
export function event84(k,a,athlete,seal){
 const summary=a.summary||a,ts=summary.startTimeInSeconds;
 if(!Number.isSafeInteger(ts)||ts<1||ts>Date.now()/1000+300)return;
 const start=new Date(ts*1000).toISOString();
 if(['dailies','sleeps','hrv'].includes(k)){
 const day=a.calendarDate;
 if(!/^\d{4}-\d\d-\d\d$/.test(day)||!Number.isFinite(Date.parse(day)))return;
 const [name,v]=k==='dailies'?['rest',finite(a.restingHeartRateInBeatsPerMinute,20,250)]:k==='hrv'?['hrv',finite(a.lastNightAvg,1,1000)]:['sleep',finite(a.durationInSeconds,1,86400)];
 if(v!==null)return {kind:'health',athlete,start,day,measures:{[name]:v}};
 return
 }
 const id=a.activityId??summary.activityId??String(a.summaryId??summary.summaryId??'').replace(/-(file|detail[s]?)$/,'');
 if((!Number.isSafeInteger(id)&&typeof id!=='string')||!/^\d{1,20}$/.test(String(id))||summary.manual===true||a.manual===true)return;
 const event=hash(String(id)),kind=k==='activityFiles'?'fit':'details';
 if(kind==='fit'&&a.fileType?.toUpperCase()!=='FIT')return;
 if(kind==='details'&&(!Array.isArray(a.samples)||a.samples.length>50000))return;
 const box=seal(athlete+event+kind,kind==='fit'?{url:checkURL(a.callbackURL)}:{samples:a.samples,laps:a.laps});
 return {athlete,event,kind,start,box};
}
function fromJSON(x,j){
 const points=x.samples.map(p=>({time:p.startTimeInSeconds*1000,distance:p.totalDistanceInMeters,
 lat:p.latitudeInDegree,lon:p.longitudeInDegree,alt:p.elevationInMeters,hr:p.heartRate,
 cad:j.sport==='course'&&Number.isFinite(p.stepsPerMinute)?p.stepsPerMinute/2:p.bikeCadenceInRPM??p.swimCadenceInStrokesPerMinute??p.stepsPerMinute,
 watts:p.powerInWatts,temp:p.airTemperatureCelcius}));
 for(const p of points)if(!Number.isFinite(p.lat)||!Number.isFinite(p.lon))p.lat=p.lon=null;
 return {format:'garmin_json',points,groups:[points],startMs:points[0]?.time,sport:j.sport,deviceAttribution:{manufacturer:'Garmin',deviceModel:null}}
}
export function process84(j,bytes,segments=[]){
 const fit=j.kind==='fit',p=fit?decode(bytes):fromJSON(bytes,j);
 if(!Number.isFinite(Date.parse(j.started))||!p.deviceAttribution||p.zwift26||!Number.isFinite(p.startMs)||Math.abs(Date.parse(j.started)-p.startMs)>60000)fail('identity');
 if(j.manual&&(Math.abs(Date.parse(j.started)-p.startMs)>5000||p.sport!==j.sport||!(+j.duration>0)||!p.durationSeconds||Math.min(Math.abs(p.durationSeconds-j.duration),Math.abs((p.fitElapsed||p.durationSeconds)-j.duration))>Math.max(10,j.duration*.02)))fail('identity');
 if(fit&&['course','velo','natation','marche'].includes(j.sport)&&p.sport!==j.sport)fail('identity');
 const virtual=/VIRTUAL|INDOOR|POOL|TREADMILL|SPINNING|ZWIFT|ROUVY/i.test(j.subtype||'')||[1,5,6,17,58].includes(p.fitSubSportCode);
 const stream=pack(p,hash(fit?bytes:JSON.stringify(bytes)),{keepGps:!virtual});
 const gps=stream.samples.filter(r=>r[2]!==null).length;
 const info={gps,records:stream.samples.length,laps:p.fitTotalLaps||p.fitLaps?.length||0,metrics:p.metrics||{},weather:virtual?null:p.weather994,virtual,
 sensors:[5,6,7].map(i=>stream.samples.filter(r=>r[i]!=null).length),passes:[],segments:segments===null?'unavailable':'checked'};
 if(!fit){
 info.lapStarts=(bytes.laps||[]).map(l=>l.startTimeInSeconds).filter(Number.isSafeInteger).slice(0,400);
 info.laps=info.lapStarts.length;
 info.temperatures=bytes.samples.map(s=>finite(s.airTemperatureCelcius,-50,80));
 }
 if(!gps||!['velo','course'].includes(j.sport)||virtual)info.segments='na';
 else for(const s of segments||[]){
 if(s.sport!==j.sport||s.review_status!=='approved'||!s.is_active)continue;
 try{for(const hit of matchSegment(s,stream))info.passes.push({id:s.id,title:String(s.title).slice(0,120),seconds:hit.seconds,startSeconds:hit.startSeconds,endSeconds:hit.endSeconds})}
 catch{info.segments='partial'}
 }
 let best=[],part=[];
 for(const r of stream.samples){if(r[8]||r[2]===null)part=[];if(r[2]!==null)part.push([r[2],r[3]]);if(part.length>best.length)best=part}
 info.preview=best.filter((_,k)=>k%Math.ceil(best.length/90)===0||k===best.length-1);
 return {stream,info}
}
async function download(url,t){
 const r=await fetch(checkURL(url),{redirect:'error',headers:{Authorization:'Bearer '+t.access},signal:AbortSignal.timeout(14000)});
 if(!r.ok)fail('file_'+r.status);
 const chunks=[];let len=0;
 for await(const b of r.body){len+=b.length;if(len>8388608)fail('size');chunks.push(b)}
 return Buffer.concat(chunks)
}
export async function worker84(req,reply,{sup,role,key,open,seal,token}){
 const secret=process.env.GARMIN_WORKER_SECRET;
 if(req.method!=='POST'||!secret||secret.length<32||!timingSafeEqual(Buffer.from(hash('Bearer '+secret)),Buffer.from(hash(req.headers.authorization||''))))return reply(403,{error:'auth'});
 const db=async(path,body,method=body?'POST':'GET')=>{
 const r=await fetch(sup+'/rest/v1/'+path,{method,headers:{apikey:role,...(role.startsWith('eyJ')?{Authorization:'Bearer '+role}:{}),'Content-Type':'application/json',Prefer:'return=representation'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
 if(!r.ok)fail('db');const txt=await r.text();return txt?JSON.parse(txt):null
 };
 try{
 const j=await db('rpc/ad84_claim',{});if(!j)return reply(200,{idle:true});
 let result;
 try{
 const x=open(key,j.athlete+j.event+j.kind,j.box);
 let bytes=x;
 if(j.kind==='fit'){
 let t=open(key,j.uid,j.sealed);
 if(hash(t.userId)!==j.athlete||!t.permissions?.includes('ACTIVITY_EXPORT'))fail('identity');
 if(t.expires<Date.now()+60000){
 t={...t,...await token({grant_type:'refresh_token',refresh_token:t.refresh})};
 const rows=await db('ad_garmin_oauth29?owner=eq.'+j.uid+'&athlete_hash=eq.'+j.athlete+'&details84=not.is.null&select=owner',{sealed:seal(key,j.uid,t)},'PATCH');
 if(!rows?.length)fail('identity');
 }
 bytes=await download(x.url,t);
 }
 let seg=[];
 if(['course','velo'].includes(j.sport))try{seg=await db('dopamine_community_segments?is_active=eq.true&review_status=eq.approved&sport=eq.'+j.sport+'&select=id,title,points,sport,is_active,review_status&limit=250')}catch{seg=null}
 try{result=process84(j,bytes,seg);if(seg?.length===250)result.info.segments='partial'}catch(e){fail(e.message==='identity'?'identity':'format')}
 }catch(e){
 const error=/^(identity|format|size|address|file_\d{3})$/.test(e.message)?e.message:'network';
 result={error,permanent:/^(identity|format|size|address|file_40[034]|file_410|file_412)$/.test(error)}
 }
 await db('rpc/ad84_finish',{ticket:j.lease,result});
 return reply(200,{processed:true})
 }catch{return reply(503,{error:'worker'})}
}
export async function attach84(req,reply,{sup,role,uid}){
 const {activity,fit}=req.body;
 if(!/^\d{1,16}$/.test(activity)||typeof fit!=='string'||fit.length>4194304||req.body.consent!==true)return reply(400,{error:'file'});
 const call=async payload=>{
  const r=await fetch(sup+'/rest/v1/rpc/ad84_attach',{method:'POST',headers:{apikey:role,...(role.startsWith('eyJ')?{Authorization:'Bearer '+role}:{}),'Content-Type':'application/json'},body:JSON.stringify({person:uid,activity,payload}),redirect:'error',signal:AbortSignal.timeout(14000)});
  if(!r.ok)fail('db');return r.json()
 };
 try{
 const job=await call(null);if(!job)return reply(404,{error:'session'});
 let segments=null;
 if(['course','velo'].includes(job.sport)){
  try{
   const res=await fetch(sup+'/rest/v1/dopamine_community_segments?is_active=eq.true&review_status=eq.approved&sport=eq.'+job.sport+'&select=id,title,points,sport,is_active,review_status&order=id&limit=250',
    {headers:{apikey:role,...(role.startsWith('eyJ')?{Authorization:'Bearer '+role}:{})},redirect:'error',signal:AbortSignal.timeout(4500)});
   if(res.ok){const list=await res.json();if(Array.isArray(list))segments=list}
  }catch{} // A catalogue outage must not prevent attaching a valid file.
 }
 const result=process84({...job,manual:true},Buffer.from(fit,'base64'),segments);
 if(segments?.length===250&&result.info.segments==='checked')result.info.segments='partial';
 result.info.manual=true;
 return await call(result)?reply(200,{ok:true}):reply(409,{error:'already'})
 }catch(e){return reply(e.message==='db'?503:422,{error:'attach'})}
}
