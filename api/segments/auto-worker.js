/* A LA DOPAMINE V9.66 - Durable AUTOMATIC homologation of original FIT passages.
 * Invoked only by the authenticated scheduler, never by a browser user.
 * Database triggers supply the queue after stream saves and segment publications.
 * Requires CRON_SECRET and a Supabase server-only secret key in Vercel.
 */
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
  return res.status(200).json(result);
 }catch(e){console.error('[gps-auto] worker_failed',String(e?.code||'error'));return res.status(e?.status||503).json({ok:false,error:e?.code||'worker_unavailable'});}
}
