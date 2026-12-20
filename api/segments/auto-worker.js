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
 if(meta.trainer===true||meta.isIndoor===true||/virtual|indoor|zwift|rouvy|tapis|home.?trainer/i.test(String(meta.sport_type||'')+' '+String(meta.terrain||'')))return false;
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
  if(Date.now()-start<18000){
    try{for(let n=0;n<3 && Date.now()-start<18000;n++){
     const j=await rpc(cfg,'ad980_claim',{});if(!j)break;
     let output;
     try{output=await enrich980(cfg,j)}catch(err){output={status:err instanceof MatchError?'gps_invalide':String(err.code||'erreur_calcul').slice(0,60)}}
     await rpc(cfg,'ad980_finish',{p_ticket:j.ticket,p_status:output.status,p_data:output.data||{}});
    }}catch{console.warn('[980] maintenance indisponible')}
  }
  if(Date.now()-start<8500){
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
