// Garmin Activity summaries only. No fetching callback URLs, no payload logging.
import {BlockList,isIPv4} from 'node:net';
const sources=new BlockList();
for(const network of ['204.77.162.0','98.199.124.0','208.65.206.0','185.207.94.0']) sources.addSubnet(network,23);
for(const network of ['185.132.79.0','198.233.176.0']) sources.addSubnet(network,24);
import {createHash,timingSafeEqual} from 'node:crypto';
const hash=v=>createHash('sha256').update(v).digest('hex');
function measure(n,max){
 return typeof n==='number' && Number.isFinite(n)&&n>=0&&n<=max?n:null;
}
export function normalize(a){
 const ts=measure(a.startTimeInSeconds,Date.now()/1000+300),sec=measure(a.durationInSeconds,604800);
 const id=a.activityId??a.summaryId;
 if(!ts||!sec||!(typeof id==='string'||Number.isSafeInteger(id))||!/^[-a-zA-Z0-9_.]{1,120}$/.test(id))throw Error('summary');
 const type=String(a.activityType||'').toUpperCase();
 const sport=/CYCL|BIKING|BICYCLE/.test(type)?'velo':/RUNNING|JOGGING/.test(type)?'course':/WALK|HIK/.test(type)?'marche':/SWIM/.test(type)?'natation':/HIIT/.test(type)?'hiit':'autres';
 const date=new Date(ts*1000),offset=a.startTimeOffsetInSeconds;
 const local=Number.isInteger(offset)&&Math.abs(offset)<=50400?new Date((ts+offset)*1000).toISOString().slice(0,19):
 new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'medium'}).format(date).replace(' ','T');
 const m=measure(a.distanceInMeters,5000000), km=m===null?null:m/1000;
 const round=(n,max)=>measure(n,max)===null?null:Math.round(n);
 return {event:hash(String(id)),sport,title:({course:'Course à pied',velo:'Vélo',marche:'Marche',natation:'Natation',hiit:'HIIT',autres:'Activité'})[sport]+' · Garmin',
 date:local.slice(0,10),startTime:local.slice(11),startDate:date.toISOString(),startDateLocal:local,
 durationSeconds:Math.round(sec),durationMinutes:sec/60,duration:Math.floor(sec/3600)+" h "+Math.floor(sec%3600/60)+" min "+Math.floor(sec%60)+" s",
 distanceKm:km,distance:km===null?'':km+' km',rawVal:['hiit','autres'].includes(sport)?sec/60:km,
 elevationM:round(a.totalElevationGainInMeters,100000),calories:round(a.activeKilocalories,100000),
 averageBpm:round(a.averageHeartRateInBeatsPerMinute,300),maxHr:round(a.maxHeartRateInBeatsPerMinute,300),
 averageCadence:round(a.averageBikeCadenceInRoundsPerMinute??a.averageRunCadenceInStepsPerMinute,400),
 averageWatts:round(a.averagePowerInWatts,4000)};
}
export default async function push(req,res){
 res.setHeader('Cache-Control','no-store');
 const end=n=>{res.statusCode=n;res.end()};
 if(req.method!=='POST')return end(405);
 const secret=process.env.GARMIN_PUSH_SECRET||'';
 // Vercel direct only. The per-app routing token never grants access by itself.
 const ip=req.headers['x-vercel-forwarded-for'];
 if(process.env.VERCEL_ENV!=='production'||!isIPv4(ip)||!sources.check(ip))return end(403);
 if(!/^[a-f0-9]{64}$/.test(secret))return end(503);
 const tag=new URL(req.url,'https://localhost').searchParams.get('channel')??req.query?.channel;
 if(typeof tag!=='string'||!/^[a-f0-9]{64}$/.test(tag)||!timingSafeEqual(Buffer.from(hash('ad76:'+secret)),Buffer.from(tag)))return end(403);
 const role=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
 const host=(process.env.SUPABASE_URL||'').trim().replace(/\/+$/,'');
 if(!role||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(host))return end(503);
 const events=[];
 try{
 const b=req.body;
 if(!b||Array.isArray(b)||!Object.keys(b).length)return end(400);
 for(const k of Object.keys(b)){
 if(!['activities','deregistrations','userPermissionsChange','userPermissions'].includes(k)||!Array.isArray(b[k]))return end(422);
 for(const a of b[k]){
 if(typeof a.userId!=='string'||!a.userId.trim())return end(422);
 const athlete=hash(a.userId);
 if(k==='activities')events.push({athlete,...normalize(a)});
 else if(k==='deregistrations')events.unshift({athlete,revoke:true});
 else {
 const p=a.permissions??a.userPermissions;
 if(!Array.isArray(p))return end(422);
 if(!p.includes('ACTIVITY_EXPORT'))events.unshift({athlete,pause:true});
 }
 }
 }
 }catch{return end(422)}
 try{
 for(let i=0;i<events.length;i+=100){
 const r=await fetch(host+'/rest/v1/rpc/ad76_enqueue',{method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
 headers:{apikey:role,...(role.startsWith('eyJ')?{Authorization:'Bearer '+role}:{}),'Content-Type':'application/json'},
 body:JSON.stringify({batch:events.slice(i,i+100)})});
 if(!r.ok)return end(503);
 }
 return end(200);
 }catch{return end(503)}
}
