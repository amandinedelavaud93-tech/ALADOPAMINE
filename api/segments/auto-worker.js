/* A LA DOPAMINE V9.66 - Durable AUTOMATIC homologation of original FIT passages.
 * Invoked only by the authenticated scheduler, never by a browser user.
 * Database triggers supply the queue after stream saves and segment publications.
 * Requires CRON_SECRET and a Supabase server-only secret key in Vercel.
 */
import {resolve980} from './elevation.js';
import crypto from 'node:crypto';
import {matchSegment,streamRows,MatchError} from './_gps-matcher-v966.js';

const MAX_WORK=6,MAX_RUNTIME_MS=32000;
class WorkerError extends Error{constructor(code,status=500){super(code);this.code=code;this.status=status;}}
function config(){
 const url=process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL;
 const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z\d.-]+\.supabase\.co\/?$/i.test(String(url||''))||!key)throw new WorkerError('server_not_configured',503);
 return {url:url.replace(/\/$/,''),key};
}
function constantTime(a,b){
 if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length||a.length<32)return false;
 return crypto.timingSafeEqual(Buffer.from(a),Buffer.from(b));
}
async function api(cfg,resource,options={}){
 const ctrl=new AbortController(),timeout=setTimeout(()=>ctrl.abort(),12000);
 try{
  const headers={apikey:cfg.key,Accept:'application/json','Cache-Control':'no-store',...options.headers};
  if(cfg.key.startsWith('eyJ'))headers.Authorization='Bearer '+cfg.key;
  const response=await fetch(cfg.url+'/rest/v1/'+resource,{...options,headers,cache:'no-store',signal:ctrl.signal,redirect:'error'});
  const data=await response.json().catch(()=>null);
  if(!response.ok){console.error('[gps-auto] supabase',response.status,String(data?.code||'unknown').slice(0,40));throw new WorkerError('supabase_request_failed');}
  return data;
 }catch(e){if(e.name==='AbortError')throw new WorkerError('supabase_timeout');throw e;}finally{clearTimeout(timeout);}
}
function params(table,filters){const q=new URLSearchParams(filters);return `${table}?${q.toString()}`;}
const one=(cfg,table,filters)=>api(cfg,params(table,{...filters,limit:1})).then(x=>Array.isArray(x)?x[0]||null:null);
const rpc=(cfg,name,body)=>api(cfg,'rpc/'+name,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const ownerSession=(uid,sid)=>({user_id:'eq.'+uid,id:'eq.'+sid,select:'id,user_id,source,session_payload'});
const original=(session,stream)=>{
 const meta=session?.session_payload||{};
 if(session?.source!=='direct_import'||meta.source!=='direct_import'||meta.provenance?.kind!=='original_device_file'||meta.provenance?.originalDeviceFile!==true)return false;
 if(meta.importFormat!=='fit'||meta.provenance.format!=='fit'||meta.importFingerprint!==meta.provenance.fileSha256)return false;
 if(!/^[a-f0-9]{64}$/.test(meta.importFingerprint||'')||meta.importFingerprint!==stream?.file_sha256||stream?.stream?.fileSha256!==stream.file_sha256||stream.import_format!=='fit'||stream.stream?.format!=='fit')return false;
 if(stream.stream?.gpsKept!==true||stream.stream?.timeMethod!=='elapsed'||!stream.route_polyline||stream.route_point_count<2)return false;
 if(!['course','velo'].includes(meta.discipline||meta.sport))return false;
 if(indoor23(meta)||meta.indoor===true||/zwift|rouvy|virtual/i.test([meta.importPlatform,meta.deviceAttribution?.manufacturer].join(' '))||meta.trainer===true||meta.isIndoor===true||/virtual|indoor|zwift|rouvy|tapis|home.?trainer/i.test(String(meta.sport_type||'')+' '+String(meta.terrain||'')))return false;
 return true;
};

async function runOne(cfg,job){
 const sid=String(job.session_id),uid=String(job.user_id),segid=String(job.segment_id);
 if(!Number.isSafeInteger(Number(sid))||Number(sid)<=0)return {result:'skipped',count:0,error:'identifiant_session_invalide'};
 const [session,stream,segment]=await Promise.all([
  one(cfg,'sessions',ownerSession(uid,sid)),
  one(cfg,'dopamine_activity_streams',{user_id:'eq.'+uid,session_id:'eq.'+sid,select:'user_id,session_id,stream,file_sha256,import_format,route_polyline,route_point_count,updated_at'}),
  one(cfg,'dopamine_community_segments',{id:'eq.'+segid,select:'id,title,sport,points,distance_m,updated_at,is_active,review_status'})
 ]);
 if(!segment||segment.is_active!==true||segment.review_status!=='approved')return {result:'skipped',count:0,error:'segment_non_public'};
 if(session?.source==='garmin_api'){
    const ticket=job.claim_token;
    const d=await rpc(cfg,'ad91_read',{ticket});
    const skip=error=>({result:'skipped',count:0,error});
    if(!d?.stream||d.sport!==segment.sport)return skip('garmin_flux_ineligible');
    if(indoor23(d.meta||{},d.sport)||indoor23(d.stream,d.sport))return skip('garmin_interieur');
    const diagnostics={};let hits;
    try{hits=matchSegment(segment,d.stream,{diagnostics});}
    catch(e){if(e instanceof MatchError)return skip(e.code);throw e;}
    if(!hits.length)console.info('[gps-auto] Garmin',String(job.id),JSON.stringify(diagnostics));
    const v=await rpc(cfg,'ad91_record',{ticket,p_segment:segid,p_athlete:uid,p_activity:Number(sid),
      p_file_sha256:d.stream.fileSha256,p_segment_updated_at:segment.updated_at,
      p_stream_updated_at:d.updated,p_passages:hits,p_algorithm:'server_full_shape_v1'});
    if(!Array.isArray(v?.matches))throw new WorkerError('garmin_rpc_invalide');
    const n=v.matches.filter(x=>x.status!=='duplicate').length;
    return {result:'done',count:n,error:n?null:hits.length?'doublon':Object.keys(diagnostics).slice(-1)[0]||'sans_passage'};
 }
 if(!session||!stream)return {result:'skipped',count:0,error:'session_ou_flux_absent'};
 if(!original(session,stream))return {result:'skipped',count:0,error:'source_fit_non_eligible'};
 if((session.session_payload.discipline||session.session_payload.sport)!==segment.sport)return {result:'skipped',count:0,error:'discipline_incompatible'};
 // A hard malformed stream is not silently treated as a zero-crossing.
 try{streamRows(stream.stream);}catch(e){if(e instanceof MatchError)return {result:'skipped',count:0,error:e.code};throw e;}
 let passages;
 const gpsDiagnostics={};
 try{passages=matchSegment(segment,stream.stream,{diagnostics:gpsDiagnostics});}
 catch(e){if(e instanceof MatchError)return {result:'skipped',count:0,error:e.code};throw e;}
 // Only aggregate counters: never print locations, trace coordinates, FIT
 // samples, user IDs, secrets, or file fingerprints in application logs.
 if(passages.length===0)console.info('[gps-auto] no_match',String(job.id),JSON.stringify(gpsDiagnostics));
 // The existing privileged SQL22 RPC performs a second, transactional check
 // of the immutable FIT fingerprint, athlete, segment, timestamps and duplicates.
 // Passing [] is intentional: it retracts stale results after a re-check.
 const verified=await rpc(cfg,'dcs_record_server_passages_v22',{
  p_segment:segid,p_athlete:uid,p_activity:Number(sid),p_file_sha256:stream.file_sha256,
  p_segment_updated_at:segment.updated_at,p_stream_updated_at:stream.updated_at,
  p_passages:passages,p_algorithm:'server_full_shape_v1'
 });
 if(!verified||!Array.isArray(verified.matches))throw new WorkerError('homologation_rpc_invalide');
 const count=verified.matches.filter(v=>v.status!=='duplicate').length;
 if(passages.length>0&&count===0)console.info('[gps-auto] matched_but_not_approved',String(job.id),verified.matches.length);
 return {result:'done',count,error:null};
}

export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET')return res.status(405).json({ok:false,error:'method_not_allowed'});
 const secret=process.env.CRON_SECRET;
 if(!constantTime(req.headers?.authorization,'Bearer '+String(secret||'')))return res.status(401).json({ok:false,error:'unauthorized'});
 try{
  const cfg=config(),start=Date.now();
  let fil95='unavailable';
  try{fil95=await auto95(cfg)}catch{console.warn('[fil98] traitement Garmin indisponible')}
  const jobs=await rpc(cfg,'dcs_gps_auto_claim_v966',{p_limit:MAX_WORK});
  if(!Array.isArray(jobs))throw new WorkerError('claim_failed');
  const result={ok:true,claimed:jobs.length,done:0,skipped:0,retried:0,verified:0};
  for(const job of jobs){
   let outcome;
   if(Date.now()-start>MAX_RUNTIME_MS)outcome={result:'retry',count:0,error:'batch_time_budget'};
   else {
    try{outcome=await runOne(cfg,job);}
    catch(e){outcome={result:'retry',count:0,error:e instanceof WorkerError?e.code:'verification_exception'};
      console.error('[gps-auto]',String(job.id),outcome.error);}
   }
   try{
    const confirmed=await rpc(cfg,'dcs_gps_auto_finish_v966',{
      p_id:job.id,p_token:job.claim_token,p_result:outcome.result,
      p_matches:outcome.count,p_error:outcome.error
    });
    if(confirmed!==true)throw new WorkerError('lease_lost');
    if(outcome.result==='done'){result.done++;result.verified+=outcome.count;}
    else if(outcome.result==='skipped')result.skipped++;
    else result.retried++;
   }catch(e){console.error('[gps-auto] job_finalization_failed',String(job.id),String(e?.code||'error'));result.retried++;}
  }
  result.fil95=fil95;
  if(Date.now()-start<18000){
    try{for(let n=0;n<3 && Date.now()-start<18000;n++){
     const j=await rpc(cfg,'ad980_claim',{});if(!j)break;
     let output;
     try{output=await enrich980(cfg,j)}catch(err){output={status:err instanceof MatchError?'gps_invalide':String(err.code||'erreur_calcul').slice(0,60)}}
     await rpc(cfg,'ad980_finish',{p_ticket:j.ticket,p_status:output.status,p_data:output.data||{}});
    }}catch{console.warn('[980] maintenance indisponible')}
  }
  if(Date.now()-start<9000){
    result.efforts19=0;
    try{
      for(let i=0;i<4&&Date.now()-start<9000;i++){
        const j=await rpc(cfg,'ad1019_take',{});
        if(!j)break;
        const outcome=compute19(j);
        if(await rpc(cfg,'ad1019_finish',{p_uid:j.uid,p_sid:j.sid,p_hash:j.hash,p_rev:j.rev,...outcome}))result.efforts19++;
      }
    }catch{result.efforts19='unavailable'}
  }
  if(Date.now()-start<11500){try{result.surface22=[];for(let i=0;i<5&&Date.now()-start<11500;i++){const code=await run22(cfg);result.surface22.push(code);if(!['complet','origine','interieur','gps','etendue'].includes(code))break}}catch{result.surface22='unavailable'}}
  if(Date.now()-start<16000){
    try{
      const {warm14}=await import('../segment1000.mjs');
      result.surface14=await warm14(cfg)
    }catch{result.surface14='unavailable'}
  }
  return res.status(200).json(result);
 }catch(e){console.error('[gps-auto] worker_failed',String(e?.code||'error'));return res.status(e?.status||503).json({ok:false,error:e?.code||'worker_unavailable'});}
}

export function stats980(rows,a,b){
 const slice=rows.filter(x=>x[0]>=a&&x[0]<=b);
 const valid=(x,lo,hi)=>Number.isFinite(x)&&x>=lo&&x<=hi;
 function avg(k,lo,hi){
  let sum=0,t=0,max=null;
  for(let i=1;i<slice.length;i++){
   const prev=slice[i-1],r=slice[i],dt=r[0]-prev[0];
   if(r[8]||dt<=0||dt>15||!valid(prev[k],lo,hi)||!valid(r[k],lo,hi))continue;
   t+=dt;sum+=dt*(prev[k]+r[k])/2;max=Math.max(max??0,prev[k],r[k]);
  }
  return t>0&&t>=.8*(b-a)?[Math.round(sum/t),max]:[null,null]
 }
 const [hr,peak]=avg(5,30,240),[cad]=avg(6,0,300),[power]=avg(7,0,3000);
 let up=0,down=0,z=null,covered=0;
 for(let i=0;i<slice.length;i++){
  const r=slice[i],alt=r[4],dt=i?r[0]-slice[i-1][0]:0;
  if(r[8]||dt>15)z=null;
  if(!valid(alt,-500,12000)){z=null;continue}
  if(z!==null){covered+=dt;const dz=alt-z;if(Math.abs(dz)<1)continue;if(dz>0)up+=dz;else down-=dz}
  z=alt;
 }
 const ok=covered>=.8*(b-a)&&covered>0;
 return {hr,peak,cad,power,up:ok?Math.round(up):null,down:ok?Math.round(down):null};
}
export async function enrich980(cfg,j){
 const e=j.effort,id=j.kind==='relief'?j.ref:e.segment_id;
 const segment=await one(cfg,'dopamine_community_segments',{id:'eq.'+id,select:'id,sport,points,distance_m,is_active,review_status'});
 if(!segment?.is_active||segment.review_status!=='approved')return {status:'non_public'};
 const geometry=segment.points;
 if(j.kind==='relief'){
  const {profile,stored}=await resolve980({url:cfg.url,secret:cfg.key},id,geometry);
  return stored?{status:'ok',data:{geometry,profile}}:{status:'cache_indisponible'};
 }
 const uid=e.athlete_id,sid=e.activity_id;
 if(!e.verified||!sid||!Number.isSafeInteger(Number(sid)))return {status:'sans_seance'};
 const [session,stream]=await Promise.all([one(cfg,'sessions',ownerSession(uid,sid)),
 one(cfg,'dopamine_activity_streams',{user_id:'eq.'+uid,session_id:'eq.'+sid,select:'stream,file_sha256,import_format,route_polyline,route_point_count,updated_at'})]);
 if(!session||!stream||!original(session,stream)||(session.session_payload.discipline||session.session_payload.sport)!==segment.sport)return {status:'FIT_non_eligible'};
 if(stream.stream.columns?.join(',')!=='t,d,lat,lon,alt,hr,cad,watts,break')return {status:'format_inconnu'};
 const start=e.start_seconds??e.start_elapsed_seconds??e.start_offset_s;
 const matches=matchSegment(segment,stream.stream).filter(p=>p.seconds===Number(e.elapsed_seconds)&&(start==null||Number(start)===p.startSeconds));
 if(matches.length!==1)return {status:matches.length?'ambigu':'passage_non_retrouve'};
 const {startSeconds:a,endSeconds:b}=matches[0];
 const metrics=stats980(stream.stream.samples,a,b);
 if(Object.values(metrics).every(v=>v==null))return {status:'mesures_absentes'};
 return {status:'ok',data:{metrics,sha:stream.file_sha256,stamp:stream.updated_at,geometry}};
}

// V10.19. Same file provenance policy, sport mapping and performance algorithm as index.html.
export function compute19(job,fil95=false){
  const SOURCE_FIELDS=/^(source|provider|origin|importedfrom|sourcetype|originalsource|sourcesystem|sourceprovenance|dataprovider|platform|importplatform|method)$/;
  const STRAVA_FIELDS=/^(source|provider|origin|importedfrom|sourcetype|originalsource|sourcesystem|sourceprovenance|dataprovider|platform|importplatform|method|creator|author|manufacturer)$/;
  const MANUAL=new Set(['manual','manuelle','manually','manual_entry']);
  const IMPORTED=new Set(['native','gpx','fit','tcx','direct_import','device_import','native_import']);
  const brands19=['Garmin','COROS','Polar','Suunto','Wahoo','Zwift','Apple Watch'];
  const brand19=x=>brands19.find(b=>b.toLowerCase()===String(x||'').trim().toLowerCase())||'';
  const SAFE_ORIGINS=new Set([...MANUAL,...IMPORTED,'personal','personnel','original_device_file','device_file','file_upload','direct_device','local_file']);
  const present=v=>v!==null&&v!==undefined&&v!==''&&v!==false&&(typeof v!=='object'||Object.keys(v).length>0);
  const value=s=>String(s??'').trim().toLowerCase();
  function origin(row) {
    if(!row||typeof row!=='object'||Array.isArray(row))return 'unknown';
    const seen=new WeakSet();let nodes=0,keys=0,bad=false,strava=false;
    function scan(item,depth=0,weather14=false){
      if(!item||typeof item!=='object')return;
      if(depth>12||seen.has(item)||++nodes>100000){bad=true;return;}seen.add(item);
      for(const name of Object.keys(item)){
        if(++keys>500000){bad=true;return;}
        const descriptor=Object.getOwnPropertyDescriptor(item,name);
        if(!descriptor||!Object.prototype.hasOwnProperty.call(descriptor,'value')){bad=true;continue;}
        const v=descriptor.value,k=name.toLowerCase().replace(/[^a-z]/g,'');
        // Donnees de feedback du Coach (pas une source d'import). Ne pas classer leur ancien champ method comme provenance.
        if(k==='coachtypevalidation') continue;
        if(k.includes('strava')&&present(v))strava=true;
        if(typeof v==='string'){
          if(STRAVA_FIELDS.test(k)&&/strava/i.test(v)||k==='id'&&/^strava[_:-]/i.test(v)||/url|uri|link/.test(k)&&/(?:^|[\s\/:.])strava\.com(?:[\/:?#\s]|$)/i.test(v))strava=true;
          // Le fournisseur météo ne désigne jamais la provenance du fichier sportif.
          if(SOURCE_FIELDS.test(k)&&v.trim()&&!SAFE_ORIGINS.has(value(v))&&!(k==='importplatform'&&brand19(v)&&item.source==='direct_import'&&item.provenance?.originalDeviceFile===true)&&!(weather14&&name==='source'&&['recent','archive'].includes(v)))bad=true;
          if(/^(kind|type)$/.test(k)&&/^(?:api(?:[_ -].*)?|.*[_ -]api|(?:.*[_ -])?export(?:[_ -].*)?|unknown|inconnue?)$/i.test(v.trim()))bad=true;
        }else if(SOURCE_FIELDS.test(k)&&present(v)&&typeof v!=='object')bad=true;
        if(v&&typeof v==='object')scan(v,depth+1,name==='wx997'&&(item===row||item===row.session_payload));
      }
    }
    scan(row);if(strava)return 'strava';if(bad)return 'unknown';
    const sources=[row.source,row.session_payload?.source].filter(present).map(value);
    if(!sources.length||sources.some(s=>!MANUAL.has(s)&&!IMPORTED.has(s)))return 'unknown';
    if(sources.every(s=>MANUAL.has(s)))return 'personal';
    if(sources.some(s=>MANUAL.has(s)))return 'unknown';
    const p=row.provenance||row.session_payload?.provenance||{};
    const format=value(p.format||row.importFormat||row.session_payload?.importFormat);
    return (p.originalDeviceFile===true||p.directDevice===true)&&['gpx','fit','tcx'].includes(format)?'personal':'unknown';
  }
  const normalize = value => String(value ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().toLowerCase().replace(/[\s_&/-]+/g,'');
  function group(value) {
    const v=normalize(value);
    if(['natation','nat','swim','swimming','openwaterswim'].includes(v))return 'natation';
    if(['velo','veloderoute','cyclisme','cycling','bike','biking','ride','virtualride','mountainbikeride','gravelride','ebikeride','emountainbikeride','vtt','gravel','handcycle','velomobile','hometrainer','ht','zwift','rouvy'].includes(v))return 'velo';
    if(['course','courseapied','cap','run','running','trail','trailrun','virtualrun','trailrunning','marathon','semimarathon'].includes(v))return 'course';
    if(['marche','marcherandonnee','marcherando','rando','randonnee','walk','walking','hike','hiking','snowshoe'].includes(v))return 'marche';
    return 'autres';
  }
  const COLUMNS=Object.freeze(['t','d','lat','lon','alt','hr','cad','watts','break']);
  const DISTANCES=Object.freeze({
    natation:Object.freeze([25,50,100,200,400,500,750,800,1000,1500,1900,2000,3000,3800,5000,10000]),
    velo:Object.freeze([100,200,400,500,1000,1500,1609.344,2000,3000,3218.688,4828.032,5000,8046.72,10000,16093.44,20000,25000,30000,35000,40000,42000,42195,50000,75000,100000,150000,160934.4]),
    course:Object.freeze([100,200,400,500,800,804.672,1000,1500,1609.344,2000,3000,3218.688,4828.032,5000,8046.72,10000,15000,16093.44,20000,21097.5,25000,30000,35000,40000,42000,42195,50000,100000]),
    marche:Object.freeze([100,200,400,500,800,804.672,1000,1500,1609.344,2000,3000,3218.688,4828.032,5000,8046.72,10000,15000,16093.44,20000,21097.5,25000,30000,35000,40000,42000,42195]),
    autres:Object.freeze([1000,5000,10000])
  });
  // These are rejection limits for this estimator, not physiological zones.
  const MAX_SPEED=Object.freeze({natation:5,velo:50,course:15,marche:10,autres:40});
  const MAX_ROWS=50000,MAX_GAP=15,POWER_GAP=5,EARTH=6371000,DEG=Math.PI/180;
  function fail(message){const e=new Error(message);e.code='invalid_performance_data';return e;}
  function finite(value,min,max){return typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max;}
  function optional(value,min,max){return value===null||finite(value,min,max);}
  function validIso(value){
    if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value))return false;
    const n=Date.parse(value);if(!Number.isFinite(n))return false;
    const expected=value.replace(/(?:\.(\d{1,3}))?Z$/,(_,s)=>'.'+String(s||'').padEnd(3,'0')+'Z');
    return new Date(n).toISOString()===expected;
  }
  function validate(stream){
    if(!stream||typeof stream!=='object'||Array.isArray(stream)||stream.schemaVersion!==1||
       !['fit','gpx','tcx'].includes(stream.format)&&!(fil95&&stream.format==='garmin_json')||!/^[a-f0-9]{64}$/.test(stream.fileSha256||'')||
       !validIso(stream.startTime)||stream.timeMethod!=='elapsed'||!['device','gps','unavailable'].includes(stream.distanceMethod)||
       typeof stream.gpsKept!=='boolean'||!Array.isArray(stream.columns)||stream.columns.length!==COLUMNS.length||stream.columns.some((v,i)=>v!==COLUMNS[i]))
      throw fail('Les relevés détaillés ont un format non reconnu. Reprends le fichier personnel d’origine.');
    const samples=stream.samples;
    if(!Array.isArray(samples)||samples.length<2||samples.length>MAX_ROWS)throw fail('Il faut entre 2 et 50 000 relevés horodatés.');
    let previous=-Infinity;
    for(let i=0;i<samples.length;i++){
      const p=samples[i];
      if(!Array.isArray(p)||p.length!==9||!finite(p[0],0,86400)||(i===0&&p[0]!==0)||p[0]<=previous||
         !optional(p[1],0,1000000)||!optional(p[2],-90,90)||!optional(p[3],-180,180)||
         !optional(p[4],-500,12000)||!optional(p[5],25,250)||!optional(p[6],0,300)||!optional(p[7],0,3000)||
         ![0,1].includes(p[8])||(i===0&&p[8]!==1)||(p[2]===null)!==(p[3]===null)||
         (!stream.gpsKept&&(p[2]!==null||p[3]!==null)))throw fail('Un relevé contient une heure, une mesure ou une position incohérente. Aucun résultat n’est calculé.');
      previous=p[0];
    }
    if(stream.deviceAttribution!=null){
      const a=stream.deviceAttribution;
      if(!a||typeof a!=='object'||Array.isArray(a)||typeof a.manufacturer!=='string'||!['garmin','coros','polar','suunto','wahoo','apple watch','zwift'].includes(String(a.manufacturer).toLowerCase())||!(a.deviceModel===null||typeof a.deviceModel==='string'&&a.deviceModel.length<=100))throw fail('L’attribution des relevés est incohérente.');
    }
    return stream;
  }
  function lowerBound(rows,value,key){let lo=0,hi=rows.length;while(lo<hi){const mid=(lo+hi)>>1;if(rows[mid][key]<value)lo=mid+1;else hi=mid;}return lo;}
  function distanceRuns(samples,sport){
    const runs=[];let run=[];const limit=MAX_SPEED[sport]||MAX_SPEED.autres;
    for(let i=0;i<samples.length;i++){
      const p=samples[i],prev=run.at(-1),d=p[1];
      if(d===null){if(run.length>1)runs.push(run);run=[];continue;}
      if(prev&&(p[8]||p[0]-prev.t>MAX_GAP||d<prev.d||(d-prev.d)/(p[0]-prev.t)>limit)){
        if(run.length>1)runs.push(run);run=[];
      }
      run.push({t:p[0],d,i});
    }
    if(run.length>1)runs.push(run);return runs;
  }
  function distinctDistances(run){
    const out=[];for(const p of run){const last=out.at(-1);if(last&&last.d===p.d){last.last=p.t;last.lastIndex=p.i;}else out.push({d:p.d,first:p.t,last:p.t,firstIndex:p.i,lastIndex:p.i});}return out;
  }
  function atDistance(nodes,d,end){
    const j=lowerBound(nodes,d,'d');if(j>=nodes.length)return null;
    const n=nodes[j];
    if(Math.abs(n.d-d)<1e-8)return {t:end?n.first:n.last,index:end?n.firstIndex:n.lastIndex,interpolated:false};
    if(!j)return null;const p=nodes[j-1],ratio=(d-p.d)/(n.d-p.d);
    return {t:p.last+ratio*(n.first-p.last),index:end?n.firstIndex:p.lastIndex,interpolated:true};
  }
  function bestDistance(runs,target){
    let best=null;
    for(const run of runs){
      if(run.at(-1).d-run[0].d+1e-8<target)continue;
      const nodes=distinctDistances(run),first=nodes[0].d,last=nodes.at(-1).d;
      function candidate(startD){
        if(startD<first-1e-8||startD+target>last+1e-8)return;
        const a=atDistance(nodes,startD,false),b=atDistance(nodes,startD+target,true);
        if(!a||!b||b.index-a.index<2)return;
        const seconds=b.t-a.t;if(!(seconds>0))return;
        if(!best||seconds<best.seconds-1e-8||(Math.abs(seconds-best.seconds)<1e-8&&a.t<best.startSeconds))
          best={kind:'distance',distanceMeters:target,seconds,startSeconds:a.t,endSeconds:b.t,sampleCount:b.index-a.index+1,interpolated:a.interpolated||b.interpolated};
      }
      // The inverse distance curve is piecewise linear. Its minimum for a
      // fixed distance lies at a start or end distance vertex. Both sets are
      // examined. Flat sections use the last start / first end timestamp;
      // a pause strictly inside a window remains in its elapsed duration.
      for(const node of nodes){candidate(node.d);candidate(node.d-target);}
    }
    return best;
  }
  function powerRuns(samples){
    const runs=[];let run=[];
    for(let i=0;i<samples.length;i++){
      const p=samples[i],prev=run.at(-1);
      if(p[7]===null){if(run.length>1)runs.push(run);run=[];continue;}
      if(prev&&(p[8]||p[0]-prev.t>POWER_GAP)){if(run.length>1)runs.push(run);run=[];}
      run.push({t:p[0],p:p[7],i});
    }
    if(run.length>1)runs.push(run);return runs;
  }
  function integralModel(run){
    const energy=[0];for(let i=1;i<run.length;i++)energy.push(energy[i-1]+(run[i-1].p+run[i].p)/2*(run[i].t-run[i-1].t));
    function at(t){
      let j=lowerBound(run,t,'t');if(j>=run.length)j=run.length-1;
      if(Math.abs(run[j].t-t)<1e-8)return {energy:energy[j],power:run[j].p,index:j};
      const i=Math.max(0,j-1),dt=t-run[i].t,slope=(run[j].p-run[i].p)/(run[j].t-run[i].t);
      return {energy:energy[i]+run[i].p*dt+slope*dt*dt/2,power:run[i].p+slope*dt,index:i};
    }
    return at;
  }
  function bestPower(runs,seconds){
    let best=null;
    for(const run of runs){
      const from=run[0].t,to=run.at(-1).t-seconds;if(to<from)continue;
      const at=integralModel(run),values=[from,to];
      for(const p of run){if(p.t>from&&p.t<to)values.push(p.t);const s=p.t-seconds;if(s>from&&s<to)values.push(s);}
      values.sort((a,b)=>a-b);const vertices=values.filter((n,i)=>i===0||Math.abs(n-values[i-1])>1e-8);
      function check(t){const a=at(t),b=at(t+seconds);if(b.index-a.index<2)return;const watts=(b.energy-a.energy)/seconds;
        if(!best||watts>best.watts+1e-8||(Math.abs(watts-best.watts)<1e-8&&t<best.startSeconds))best={kind:'power',durationSeconds:seconds,watts,startSeconds:t,endSeconds:t+seconds,sampleCount:b.index-a.index+1,interpolated:true};
      }
      for(let i=0;i<vertices.length;i++){
        const t=vertices[i];check(t);if(!i)continue;const prev=vertices[i-1];
        const da=at(prev+seconds).power-at(prev).power,db=at(t+seconds).power-at(t).power;
        // Extrema inside a piece are where end power equals start power.
        if(da>0&&db<0){const root=prev+(t-prev)*da/(da-db);if(root>prev&&root<t)check(root);}
      }
    }
    return best;
  }
  function analyze(stream,sport){
    validate(stream);const family=Object.prototype.hasOwnProperty.call(DISTANCES,sport)?sport:'autres';
    const runs=stream.distanceMethod==='unavailable'?[]:distanceRuns(stream.samples,family),powers=family==='velo'?powerRuns(stream.samples):[];
    const distanceRecords=DISTANCES[family].map(d=>bestDistance(runs,d)).filter(Boolean);
    const powerRecords=family==='velo'?[300,1200,3600].map(t=>bestPower(powers,t)).filter(Boolean):[];
    return {version:1,sport:family,records:[...distanceRecords,...powerRecords],samples:stream.samples.length,
      distanceMethod:stream.distanceMethod,timeMethod:'elapsed',usableDistanceRuns:runs.length,usablePowerRuns:powers.length,
      note:'Estimation sur les relevés conservés. Le temps écoulé inclut les pauses. Les coupures, distances incohérentes et fenêtres sans mesures suffisantes sont exclues.'};
  }

 if(fil95)return analyze(job.stream,job.sport);
 const {meta:m,stream:st,fmt,hash}=job;
 const reject=p_reason=>({p_reason,p_records:null,p_sport:null});
 if(!m||m.source!=='direct_import'||origin(m)!=='personal'||m.provenance?.format!==fmt||
    m.provenance.kind!=='original_device_file'||m.provenance.originalDeviceFile!==true||
    m.importFingerprint!==hash||m.provenance.fileSha256!==hash||m.importFormat!==fmt)return reject('origine');
 if(!st||st.fileSha256!==hash||st.format!==fmt)return reject('format');
 const raw=[m.discipline,m.sport].find(v=>v&&!['competition','activite','activity'].includes(normalize(v)));
 if(!raw)return reject('sport');
 const sport=group(raw);
 try{
  const result=analyze(st,sport);
  return {p_reason:null,p_sport:sport,p_records:result.records.map(r=>({...r,distanceMethod:result.distanceMethod}))}
 }catch{return reject('releves')}
}

// V10.22. Une zone par passage. Le tracé privé ne quitte pas le traitement.
const cache22=new Map();
async function tile22(cell){
 const cached=cache22.get(cell);
 if(cached?.until>Date.now())return cached.ways;
 const {default:terrain}=await import('../terrain998.mjs');
 let status=200;
 const data=await terrain({method:'GET',headers:{},query:{cell,layers:'fr'}},{setHeader(){},status(s){status=s;return this},json(x){return x}});
 if(!data||data.cell!==cell||!Array.isArray(data.ways))throw Error('map');
 if(cache22.size>=6)cache22.delete(cache22.keys().next().value);
 cache22.set(cell,{until:Date.now()+900000,ways:data.ways});
 return data.ways
}
function points22(j){
 const st=j.stream;
 if(st?.gpsKept===false)return [];
 const a=[];
 if(typeof j.poly==='string'&&j.poly.length>0){
   let i=0,x=0,y=0;
   function delta(){
     let v=0,b=0,k=0;do{if(i>=j.poly.length||k>30)throw Error('gps');b=j.poly.charCodeAt(i++)-63;if(b<0||b>63)throw Error('gps');v|=(b&31)<<k;k+=5}while(b>=32);
     return v&1?~(v>>1):v>>1
   }
   while(i<j.poly.length){x+=delta();y+=delta();a.push([x/1e5,y/1e5]);if(a.length>150000)throw Error('gps')}
 }else if(st?.gpsKept===true&&Array.isArray(st.samples)){
   for(const p of st.samples)if(Number.isFinite(p?.[2])&&Number.isFinite(p?.[3]))a.push([p[2],p[3]])
 }
 return a
}
function indoor23(s={},k=s.discipline||s.sport){
 const fields=[s.sport_type,s.sportType,s.stravaSportType,s.stravaSummary?.sport_type,s.stravaSummary?.sportType,s.stravaDetails?.sport_type,s.stravaSummary?.type,s.stravaDetails?.type,s.type,s.subSport,s.importPlatform,s.deviceAttribution?.manufacturer,s.provenance?.deviceAttribution?.manufacturer,s.terrain].join(' ');
 if(s.virtual===true||/virtual|virtuel|zwift|rouvy|onelap|mywhoosh/i.test(fields))return 'Virtuel';
 if(s.indoor===true||s.isIndoor===true||s.trainer===true||s.stravaSummary?.trainer===true||s.stravaDetails?.trainer===true||/home.?trainer|tapis|indoor|treadmill|int[eé]rieur|spinning|stationary/i.test(fields)||k==='velo'&&+s.fitSubSportCode===6||['course','marche'].includes(k)&&+s.fitSubSportCode===1)
 return k==='velo'?'Home-trainer':k==='course'||k==='marche'?'Tapis':'Intérieur';
 return ''
}
export async function surface22(j,getTile=tile22){
   const SOURCE_FIELDS=/^(source|provider|origin|importedfrom|sourcetype|originalsource|sourcesystem|sourceprovenance|dataprovider|platform|importplatform|method)$/;
  const STRAVA_FIELDS=/^(source|provider|origin|importedfrom|sourcetype|originalsource|sourcesystem|sourceprovenance|dataprovider|platform|importplatform|method|creator|author|manufacturer)$/;
  const MANUAL=new Set(['manual','manuelle','manually','manual_entry']);
  const IMPORTED=new Set(['native','gpx','fit','tcx','direct_import','device_import','native_import']);
  const brands19=['Garmin','COROS','Polar','Suunto','Wahoo','Zwift','Apple Watch'];
  const brand19=x=>brands19.find(b=>b.toLowerCase()===String(x||'').trim().toLowerCase())||'';
  const SAFE_ORIGINS=new Set([...MANUAL,...IMPORTED,'personal','personnel','original_device_file','device_file','file_upload','direct_device','local_file']);
  const present=v=>v!==null&&v!==undefined&&v!==''&&v!==false&&(typeof v!=='object'||Object.keys(v).length>0);
  const value=s=>String(s??'').trim().toLowerCase();
  function origin(row) {
    if(!row||typeof row!=='object'||Array.isArray(row))return 'unknown';
    const seen=new WeakSet();let nodes=0,keys=0,bad=false,strava=false;
    function scan(item,depth=0,weather14=false){
      if(!item||typeof item!=='object')return;
      if(depth>12||seen.has(item)||++nodes>100000){bad=true;return;}seen.add(item);
      for(const name of Object.keys(item)){
        if(++keys>500000){bad=true;return;}
        const descriptor=Object.getOwnPropertyDescriptor(item,name);
        if(!descriptor||!Object.prototype.hasOwnProperty.call(descriptor,'value')){bad=true;continue;}
        const v=descriptor.value,k=name.toLowerCase().replace(/[^a-z]/g,'');
        // Donnees de feedback du Coach (pas une source d'import). Ne pas classer leur ancien champ method comme provenance.
        if(k==='coachtypevalidation') continue;
        if(k.includes('strava')&&present(v))strava=true;
        if(typeof v==='string'){
          if(STRAVA_FIELDS.test(k)&&/strava/i.test(v)||k==='id'&&/^strava[_:-]/i.test(v)||/url|uri|link/.test(k)&&/(?:^|[\s\/:.])strava\.com(?:[\/:?#\s]|$)/i.test(v))strava=true;
          // Le fournisseur météo ne désigne jamais la provenance du fichier sportif.
          if(SOURCE_FIELDS.test(k)&&v.trim()&&!SAFE_ORIGINS.has(value(v))&&!(k==='importplatform'&&brand19(v)&&item.source==='direct_import'&&item.provenance?.originalDeviceFile===true)&&!(weather14&&name==='source'&&['recent','archive'].includes(v)))bad=true;
          if(/^(kind|type)$/.test(k)&&/^(?:api(?:[_ -].*)?|.*[_ -]api|(?:.*[_ -])?export(?:[_ -].*)?|unknown|inconnue?)$/i.test(v.trim()))bad=true;
        }else if(SOURCE_FIELDS.test(k)&&present(v)&&typeof v!=='object')bad=true;
        if(v&&typeof v==='object')scan(v,depth+1,name==='wx997'&&(item===row||item===row.session_payload));
      }
    }
    scan(row);if(strava)return 'strava';if(bad)return 'unknown';
    const sources=[row.source,row.session_payload?.source].filter(present).map(value);
    if(!sources.length||sources.some(s=>!MANUAL.has(s)&&!IMPORTED.has(s)))return 'unknown';
    if(sources.every(s=>MANUAL.has(s)))return 'personal';
    if(sources.some(s=>MANUAL.has(s)))return 'unknown';
    const p=row.provenance||row.session_payload?.provenance||{};
    const format=value(p.format||row.importFormat||row.session_payload?.importFormat);
    return (p.originalDeviceFile===true||p.directDevice===true)&&['gpx','fit','tcx'].includes(format)?'personal':'unknown';
  }

 const m=j.meta,st=j.stream,k=m.sport||m.discipline;
 const skip=code=>({code,stamp:null,m:null});
 if(!['course','velo','marche'].includes(k)||origin(m)!=='personal'||m.source!=='direct_import'||m.provenance?.originalDeviceFile!==true||m.provenance.kind!=='original_device_file'||!(/^[a-f0-9]{64}$/.test(j.hash))||j.hash!==m.importFingerprint||j.hash!==m.provenance.fileSha256||m.importFormat!==j.fmt||m.provenance.format!==j.fmt||st&&(st.fileSha256!==j.hash||st.format!==j.fmt))return skip('origine');
 if(indoor23(m,k)||m.indoor||m.trainer||m.isIndoor||k==='velo'&&+m.fitSubSportCode===6||k==='course'&&+m.fitSubSportCode===1||/zwift|rouvy|virtual|tapis|home.?trainer|indoor|treadmill/i.test([m.terrain,m.sport_type,m.importPlatform,m.deviceAttribution?.manufacturer,m.provenance?.deviceAttribution?.manufacturer].join(' ')))return skip('interieur');
 const stamp=[m.date,k,j.hash,m.distanceKm??m.distance].join('|');
 if(j.saved===stamp&&j.unknown===0)return skip('complet');
 let pts;try{pts=points22(j)}catch{return skip('gps')}
 if(pts.length<2||pts.some(p=>Math.abs(p[0])>=90||Math.abs(p[1])>=180||p[0]===0&&p[1]===0))return skip('gps');
 const cellOf=p=>Math.floor(p[0]*20)+'_'+Math.floor(p[1]*20);
 const cells=[...new Set(pts.slice(0,-1).filter((p,i)=>p[0]!==pts[i+1][0]||p[1]!==pts[i+1][1]).map(cellOf))];
 if(!cells.length||!cells[j.idx])return skip('gps');
 if(cells.length>128)return skip('etendue');
 const tileKey=cells[j.idx],rows=await getTile(tileKey);
 const ways=rows.map(([surface,coords,provider])=>({ign:provider==='ign',tags:{surface},geometry:coords.map(([lat,lon])=>({lat,lon}))}));
 const palette=[
 ['Bitume','#54baff'],['Gravier / pierres','#e8b060'],['Terre','#eb8358'],['Pavés','#bc97ff'],['Sable','#ffe29b'],['Route revêtue','#57dfc2'],['Chemin / non revêtu','#82dc6b'],['Autre','#eb99c6'],['Inconnu','#8394a7']
];
const classify=v=>{
 if(!v||/^(unknown|yes|no|undefined)$/.test(v)||v.includes(';'))return 8;
 const i=[/^asphalt$/, /^(fine_gravel|gravel|pebblestone|rock|rocks|stone|stones)$/, /^(ground|earth|dirt|mud|clay)$/, /^(paving_stones|sett|unhewn_cobblestone|cobblestone)(:.*)?$/, /^sand$/, /^(paved|concrete|chipseal)(:.*)?$/, /^(unpaved|compacted|grass|woodchips|grass_paver)$/].findIndex(x=>x.test(v));return i<0?7:i
};
function totals(m){
 const total=m.reduce((s,n)=>s+n,0),paved=(m[0]+m[3]+m[5])/total,loose=(m[1]+m[2]+m[4]+m[6])/total;
 const kind=paved>=.7?'route':loose>=.7?'chemin':paved>=.25&&loose>=.25&&paved+loose>=.7?'mixte':'';
 return {total,paved,loose,kind}
}
function frame(points){
 const [lat,lon]=points[0],scale=111320*Math.cos(lat*Math.PI/180);
 return (a,b)=>[(b-lon)*scale,(a-lat)*111320]
}
function match(points,ways,drawn=false){
 const project=frame(points),path=points.map(p=>project(...p)),grid=new Map(),lengths=palette.map(()=>0),runs=[];
 const cell=n=>Math.floor(n/40),key=(x,y)=>x+','+y;
 let edges=0;
 for(const way of ways){
 const type=way.trusted?way.kind:classify(way.tags?.surface);
 let last=null;
 for(const p of way.geometry||[]){
 if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)){last=null;continue}
 const curr=project(p.lat,p.lon);
 if(last){
 const [a,b]=last,[c,h]=curr,dx=c-a,dy=h-b,len=Math.hypot(dx,dy);
 if(len>0&&len<2000){
 const edge={a,b,dx,dy,len,type,trusted:way.trusted,ign:way.ign};
 for(let i=cell(Math.min(a,c)-18);i<=cell(Math.max(a,c)+18);i++)for(let j=cell(Math.min(b,h)-18);j<=cell(Math.max(b,h)+18);j++){
 if(++edges>900000)throw Error('Zone trop dense pour une estimation locale.');
 const k=key(i,j);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(edge)
 }
 }
 }
 last=curr
 }
 }
const sources5={osm:0,ign:0,trusted:0};let source; function nearest(x,y,dx,dy,len){
 let best=18,second=Infinity,kind=8;let verified=-1;source='osm';let backup=Infinity,other=Infinity,fallback=8;
 for(const e of grid.get(key(cell(x),cell(y)))||[]){
 const u=Math.min(1,Math.max(0,((x-e.a)*e.dx+(y-e.b)*e.dy)/(e.len*e.len)));
 const angle=Math.min(1,Math.abs(dx*e.dx+dy*e.dy)/(len*e.len));
 const score=Math.hypot(x-e.a-u*e.dx,y-e.b-u*e.dy)+6*(1-angle);if(e.trusted){
 if(angle>.94&&u>0&&u<1&&score<=9)verified=verified===-1||verified===e.type?e.type:8;
 continue
 }if(e.ign){
 if(angle<.90||score>12)continue;
 if(score<backup){if(e.type!==fallback)other=backup;backup=score;fallback=e.type}
 else if(e.type!==fallback)other=Math.min(other,score);
 continue
 }
 if(angle<.75)continue;
 if(score<best){if(best<18&&e.type!==kind)second=best;best=score;kind=e.type}
 else if(kind!==e.type)second=Math.min(second,score)
 }
if(verified>=0){source='trusted';return verified}
 if(best<18&&second-best<2)return 8;
 if(kind!==8&&best<=backup+4)return kind;
 if(other-backup>=2&&backup<=best+4){source='ign';return fallback}
 return 8
 }
 let sum=0;
 for(let i=1;i<path.length;i++){
 const [x,y]=path[i-1],[a,b]=path[i],dx=a-x,dy=b-y,len=Math.hypot(dx,dy);
 if(!len||cellOf(points[i-1])!==tileKey)continue;
 sum+=len;if(sum>350000)throw Error('Tracé trop long ou interrompu.');
 const count=Math.ceil(len/15);
 for(let j=0;j<count;j++){
 const mid=(j+.5)/count,k=len>(drawn?505:250)?8:nearest(x+dx*mid,y+dy*mid,dx,dy,len);
 lengths[k]+=len/count;if(k!==8)sources5[source]+=len/count;
 const end=i-1+(j+1)/count;if(runs.at(-1)?.[0]===k)runs.at(-1)[1]=end;else runs.push([k,end])
 }
 }
 if(!sum)throw Error('Tracé incomplet.');
 return {m:lengths,runs,sources5}
}
 let part;
 try{part=match(pts,ways).m.map((v,i)=>v+(j.acc?.[i]||0))}catch{return skip('etendue')}
 const sum=part.reduce((a,b)=>a+b,0);
 if(sum>350000)return skip('etendue');
 if(j.idx===cells.length-1&&+m.distanceKm>0&&Math.abs(sum-1000*m.distanceKm)>Math.max(100,250*m.distanceKm))return skip('gps');
 return {code:j.idx+1<cells.length?'suite':'fin',stamp,m:part}
}
async function run22(cfg){
 const j=await rpc(cfg,'ad22_take',{});if(!j)return 'idle';
 let out;try{out=await surface22(j)}catch{out={code:'erreur',stamp:null,m:null}}
 return await rpc(cfg,'ad22_finish',{u:j.uid,s:j.sid,l:j.token,...out})?out.code:'expired'
}

// Fil Garmin 10.95. Seuls les résultats agrégés et l'extrait passent dans le Fil.
async function auto95(cfg){
 const j=await rpc(cfg,'ad95_take',{});if(!j)return 'idle';
 const {ticket,ref,stamp,since,stream,sport}=j;
 let data={p_map:null,p_stats:null};
 try{data=summary95(stream,sport)}catch{console.warn('[fil98] relevés incompatibles');return 'invalid_stream'}
 return await rpc(cfg,'ad95_finish',{p_ticket:ticket,p_ref:ref,p_stamp:stamp,p_since:since,...data})?'added':'skipped'
}
function summary95(stream,sport){
 if(!['course','marche','velo'].includes(sport)||!['fit','garmin_json'].includes(stream.format))throw Error();
 const result=compute19({stream,sport},true),rows=stream.samples;
 const efforts=result.records.filter(x=>x.kind==='distance'&&x.seconds>0).map(x=>[Math.round(x.distanceMeters),Math.round(x.seconds)]);
 const zones=[0,0,0,0,0],splits=[];
 let km=1,last=0,gap=false,ok=Number.isFinite(rows[0][1])&&stream.distanceMethod!=='unavailable';
 for(let i=1;i<rows.length;i++){
  const a=rows[i-1],b=rows[i],dt=b[0]-a[0];
  if(a[1]==null||b[1]==null||b[1]<a[1]){ok=false;continue}
  const v=(b[1]-a[1])/dt;
  if(b[8]||dt>15)gap=true;
  else if(sport!=='velo'&&dt>.01&&v>.4&&v<15){
   const t=1000/v;zones[t>=420?0:t>=360?1:t>=300?2:t>=240?3:4]+=dt
  }
  if(v>(sport==='velo'?50:15))ok=false;
  while(ok&&km<=200&&v>0&&b[1]>=rows[0][1]+km*1000){
   const t=a[0]+(rows[0][1]+km*1000-a[1])/v;
   splits.push([km++,Math.round(t-last),+gap]);last=t;gap=false
  }
 }
 const z=zones.some(Boolean)?zones.map(Math.round):[];
 return {p_stats:efforts.length||splits.length||z.length?{efforts,splits,zones:z}:null,p_map:stream.gpsKept?mask95(rows):null}
}
function mask95(rows){
 const rad=Math.PI/180;
 function dist(a,b){
  const h=Math.sin((a[0]-b[0])*rad/2)**2+Math.cos(a[0]*rad)*Math.cos(b[0]*rad)*Math.sin((a[1]-b[1])*rad/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,h)))
 }
 // Do not infer the original start or finish if either is missing.
 const hasGPS=p=>Number.isFinite(p?.[2])&&Number.isFinite(p?.[3]);
 if(!hasGPS(rows[0])||!hasGPS(rows.at(-1)))return null;
 const pts=rows.map(p=>[p[2],p[3]]),ends=[pts[0],pts.at(-1)];
 let best=[],max=0,part=[],length=0;
 for(const [i,p] of pts.entries()){
  if(!hasGPS(rows[i])){part=[];length=0;continue}
  if(i&&(!hasGPS(rows[i-1])||rows[i][8]||rows[i][0]-rows[i-1][0]>15||dist(p,pts[i-1])>250)){
   part=[];length=0
  }
  if(ends.some(e=>dist(p,e)<510)){part=[];length=0;continue}
  if(part.length)length+=dist(part.at(-1),p);
  part.push(p);if(part.length>=5&&length>max){best=part;max=length}
 }
 if(max<300||best.length<5)return null;
 const step=Math.ceil(best.length/550);
 const path=best.filter((_,i)=>!(i%step)||i===best.length-1).map(p=>p.map(x=>+x.toFixed(5)));
 // Toute corde dessinée doit aussi rester hors des deux disques de 500 m.
 for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],d=dist(a,b);
  if(Math.abs(a[1]-b[1])>180||Math.abs(a[0])>85||d>1000)return null;
  const n=Math.max(1,Math.ceil(d/5));
  for(let k=0;k<=n;k++){
   const p=[a[0]+(b[0]-a[0])*k/n,a[1]+(b[1]-a[1])*k/n];
   if(ends.some(e=>dist(p,e)<505))return null
  }
 }
 return path
}
