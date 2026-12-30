import {event84} from './_detail84.js';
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
 const raw=String(a.activityType||'').trim().toUpperCase().replace(/[ -]+/g,'_');
 const type=/^[A-Z][A-Z0-9_]{0,62}$/.test(raw)?raw:'OTHER';
 const sport=/^(?:(?:INDOOR_|OUTDOOR_|OPEN_WATER_|LAP_|POOL_)?SWIMMING|SWIM|POOL_SWIM|OPEN_WATER_SWIM)$/.test(type)?'natation':
 /^(?:[A-Z_]*CYCLING|[A-Z_]*BIKING|BMX|CYCLOCROSS|E_BIKE_FITNESS|E_BIKE_MOUNTAIN|E_ENDURO_MTB|ENDURO_MTB|MTB|VIRTUAL_RIDE|RIDE|BIKE|BICYCLE|SPINNING)$/.test(type)?'velo':
 /^(?:[A-Z_]*RUNNING|OBSTACLE_RUN|ULTRA_RUN|VIRTUAL_RUN|TRAIL_RUN|RUN|JOGGING|TREADMILL|WHEELCHAIR_PUSH_RUN)$/.test(type)?'course':
 /^(?:[A-Z_]*WALKING|WALK|HIKE|HIKING|RUCKING|WHEELCHAIR_PUSH_WALK)$/.test(type)?'marche':
 /^(?:HIIT|CROSSFIT|HIGH_INTENSITY_INTERVAL_TRAINING)$/.test(type)?'hiit':'autres';
 const title79=({INDOOR_CARDIO:'Cardio',CARDIO:'Cardio',STRENGTH_TRAINING:'Musculation',INDOOR_ROWING:'Rameur',ROWING:'Aviron',YOGA:'Yoga',PILATES:'Pilates',MOBILITY:'Mobilité',ELLIPTICAL:'Elliptique',LAP_SWIMMING:'Natation en piscine',OPEN_WATER_SWIMMING:'Natation en eau libre',VIRTUAL_RIDE:'Vélo virtuel',INDOOR_CYCLING:'Vélo intérieur',TRAIL_RUNNING:'Trail',TREADMILL_RUNNING:'Course sur tapis',HIKING:'Randonnée',SOCCER:'Football',BOXING:'Boxe',PADDELBALL:'Padel',TENNIS:'Tennis',BASKETBALL:'Basket',JUMP_ROPE:'Corde à sauter'})[type];
 const date=new Date(ts*1000),offset=a.startTimeOffsetInSeconds;
 const local=Number.isInteger(offset)&&Math.abs(offset)<=50400?new Date((ts+offset)*1000).toISOString().slice(0,19):
 new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Paris',dateStyle:'short',timeStyle:'medium'}).format(date).replace(' ','T');
 const m=measure(a.distanceInMeters,5000000), km=m===null?null:m/1000;
 const round=(n,max)=>measure(n,max)===null?null:Math.round(n);
 return {event:hash(String(id)),sport,subSport:type,indoor:/INDOOR|TREADMILL|ELLIPTICAL|STAIR_CLIMBING|SPINNING/.test(type)||undefined,virtual:type.startsWith('VIRTUAL_')||undefined,
 numberOfActiveLengths:round(a.numberOfActiveLengths,100000),steps:round(a.steps,2000000),
 elevationLossM:round(a.totalElevationLossInMeters,100000),maxSpeedMps:measure(a.maxSpeedInMetersPerSecond,150),
 averageSpeedMps:measure(a.averageSpeedInMetersPerSecond,150),averagePaceMinKm:measure(a.averagePaceInMinutesPerKilometer,2000),
 maxCadence:round(a.maxBikeCadenceInRoundsPerMinute??a.maxRunCadenceInStepsPerMinute??a.maxPushCadenceInPushesPerMinute,400),
 title:(title79||({course:'Course à pied',velo:'Vélo',marche:'Marche',natation:'Natation',hiit:'HIIT',autres:'Activité'})[sport])+' · Garmin',
 date:local.slice(0,10),startTime:local.slice(11),startDate:date.toISOString(),startDateLocal:local,
 durationSeconds:Math.round(sec),durationMinutes:sec/60,duration:Math.floor(sec/3600)+" h "+Math.floor(sec%3600/60)+" min "+Math.floor(sec%60)+" s",
 distanceKm:km,distance:km===null?'':km+' km',rawVal:['hiit','autres'].includes(sport)?sec/60:km,
 elevationM:round(a.totalElevationGainInMeters,100000),calories:round(a.activeKilocalories,100000),
 averageBpm:round(a.averageHeartRateInBeatsPerMinute,300),maxHr:round(a.maxHeartRateInBeatsPerMinute,300),
 averageCadence:round(a.averageBikeCadenceInRoundsPerMinute??a.averageRunCadenceInStepsPerMinute??a.averageSwimCadenceInStrokesPerMinute??a.averagePushCadenceInPushesPerMinute,400),
 averageWatts:round(a.averagePowerInWatts,4000)};
}
export default async function push(req,res,seal){
 res.setHeader('Cache-Control','no-store');
 const end=(n,reason)=>{
   // Never include request objects, URLs, credentials or user data.
   if(n===200) console.info('GARMIN77',reason);
   else console.warn('GARMIN77',n,reason);
   res.statusCode=n;res.end();
 };
 if(req.method!=='POST')return end(405,'method');
 if(process.env.VERCEL_ENV!=='production')return end(403,'environment');
 const raw=req.headers['x-vercel-forwarded-for'];
 if(!raw)return end(403,'source_missing');
 if(typeof raw!=='string')return end(403,'source_format');
 const ip=raw.trim().replace(/^::ffff:/i,'');
 if(!isIPv4(ip))return end(403,'source_format');
 if(!sources.check(ip))return end(403,'source_denied');
 const secret=process.env.GARMIN_PUSH_SECRET||'';
 if(!/^[a-f0-9]{64}$/.test(secret))return end(503,'secret_config');
 const url=new URL(req.url,'https://localhost');
 const tags=[];
 const prefix='/api/garmin/push/';
 if(url.pathname.startsWith(prefix))tags.push(url.pathname.slice(prefix.length));
 for(const k of ['ad77_channel','channel']){
   const values=url.searchParams.getAll(k);
   if(values.length>1)return end(403,'channel_multiple');
   tags.push(...values);
   if(req.query?.[k]!==undefined)tags.push(req.query[k]);
 }
 if(!tags.length)return end(403,'channel_missing');
 if(tags.some(t=>typeof t!=='string'||!/^[a-f0-9]{64}$/.test(t)))return end(403,'channel_format');
 if(new Set(tags).size!==1)return end(403,'channel_conflict');
 if(!timingSafeEqual(Buffer.from(hash('ad76:'+secret)),Buffer.from(tags[0])))return end(403,'channel_mismatch');
 const role=(process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY||'').trim();
 const host=(process.env.SUPABASE_URL||'').trim().replace(/\/+$/,'');
 if(!role||!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(host))return end(503,'database_config');
 const extra=[],events=[];
 try{
 const b=req.body;
 if(!b||Array.isArray(b)||!Object.keys(b).length)return end(400,'empty_body');
 for(const k of Object.keys(b)){
 if(['activityFiles','activityDetails','dailies','hrv','sleeps'].includes(k)&&Array.isArray(b[k])){for(const a of b[k]){if(!a?.userId||typeof a.userId!=='string')continue;const data=event84(k,a,hash(a.userId),seal);if(data)extra.push(data)}continue}
 if(!['activities','deregistrations','userPermissionsChange','userPermissions'].includes(k)||!Array.isArray(b[k]))return end(422,'payload_format');
 for(const a of b[k]){
 if(typeof a.userId!=='string'||!a.userId.trim())return end(422,'payload_format');
 const athlete=hash(a.userId);
 if(k==='activities')events.push({athlete,...normalize(a)});
 else if(k==='deregistrations')events.unshift({athlete,revoke:true});
 else {
 const p=a.permissions??a.userPermissions;
 if(!Array.isArray(p))return end(422,'payload_format');
 if(!p.includes('HEALTH_EXPORT'))extra.unshift({athlete,kind:'no_health'});
 if(!p.includes('ACTIVITY_EXPORT'))events.unshift({athlete,pause:true});
 }
 }
 }
 }catch{return end(422,'payload_format')}
 try{
 for(let i=0;i<events.length;i+=100){
 const r=await fetch(host+'/rest/v1/rpc/ad76_enqueue',{method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
 headers:{apikey:role,...(role.startsWith('eyJ')?{Authorization:'Bearer '+role}:{}),'Content-Type':'application/json'},
 body:JSON.stringify({batch:events.slice(i,i+100)})});
 if(!r.ok)return end(503,'enqueue_http_'+r.status);
 }
 for(let i=0;i<extra.length;i+=20){
 const r=await fetch(host+'/rest/v1/rpc/ad84_receive',{method:'POST',redirect:'error',signal:AbortSignal.timeout(9000),
 headers:{apikey:role,...(role.startsWith('eyJ')?{Authorization:'Bearer '+role}:{}),'Content-Type':'application/json'},
 body:JSON.stringify({batch:extra.slice(i,i+20)})});
 if(!r.ok)return end(503,'details_queue');
 }
 return end(200,events.length+extra.length?'queued':'no_event');
 }catch{return end(503,'enqueue_error')}
}
