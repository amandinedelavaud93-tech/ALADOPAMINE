/* A LA DOPAMINE V9.22 -- function Vercel autonome (aucun module externe).
 * Ne jamais placer les secrets Supabase dans index.html. */
import crypto from 'node:crypto';
class HttpError extends Error {constructor(code,status=400){super(code);this.code=code;this.status=status;}}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ACTIVITY=/^[1-9]\d{0,15}$/;
function config(){
 const url=process.env.SUPABASE_URL||process.env.NEXT_PUBLIC_SUPABASE_URL;
 const anon=process.env.SUPABASE_ANON_KEY||process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY||process.env.SUPABASE_PUBLISHABLE_KEY;
 const secret=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!/^https:\/\/[a-z0-9.-]+\.supabase\.co\/?$/i.test(url||'')||!anon||!secret)throw new HttpError('server_not_configured',503);
 return {url:url.replace(/\/$/,''),anon,secret};
}
function reply(res,status,data){res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');return res.status(status).json(data);}
function error(res,e){const status=e instanceof HttpError?e.status:500;const code=e instanceof HttpError?e.code:'service_unavailable';if(!(e instanceof HttpError))console.error('[segments]',String(e?.message||e).slice(0,120));return reply(res,status,{ok:false,error:code});}
async function request(url,options={},timeout=9500){const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeout);try{return await fetch(url,{...options,signal:controller.signal,redirect:'error'});}catch(e){if(e?.name==='AbortError')throw new HttpError('service_timeout',504);throw new HttpError('service_unavailable',503);}finally{clearTimeout(timer);}}
function serviceHeaders(cfg,extra={}){const h={apikey:cfg.secret,Accept:'application/json',...extra};if(cfg.secret.startsWith('eyJ'))h.Authorization='Bearer '+cfg.secret;return h;}
async function authenticate(req,cfg){
 const auth=String(req.headers?.authorization||'');if(!/^Bearer [A-Za-z0-9_.-]+$/.test(auth))throw new HttpError('authentication_required',401);
 const res=await request(cfg.url+'/auth/v1/user',{headers:{apikey:cfg.anon,Authorization:auth,Accept:'application/json'}},8000);
 if(res.status===401||res.status===403)throw new HttpError('authentication_invalid',401);if(!res.ok)throw new HttpError('authentication_unavailable',503);
 const data=await res.json().catch(()=>null);if(!UUID.test(String(data?.id||'')))throw new HttpError('authentication_invalid',401);return String(data.id);
}
async function rest(cfg,table,params,options={}){
 const url=new URL(cfg.url+'/rest/v1/'+table);for(const [k,v] of Object.entries(params||{}))url.searchParams.set(k,String(v));
 const res=await request(url.href,{...options,headers:serviceHeaders(cfg,options.headers||{})},9000);
 const result=await res.json().catch(()=>null);
 if(res.status===404||res.status===400&&String(result?.code||'').includes('PGRST'))throw new HttpError('database_schema_missing',503);
 if(!res.ok)throw new HttpError(res.status===401||res.status===403?'database_forbidden':'database_unavailable',503);
 return result;
}
async function rpc(cfg,name,args){return rest(cfg,'rpc/'+name,{}, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(args)});}
function single(v){return typeof v==='string'?v:'';}
function requireUuid(v){if(!UUID.test(single(v)))throw new HttpError('invalid_segment',400);return v.toLowerCase();}
function requireSessionId(v){if(!ACTIVITY.test(String(v||''))||!Number.isSafeInteger(Number(v)))throw new HttpError('invalid_session',400);return String(v);}
function hash(v){return crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex');}
function hav(a,b){const r=Math.PI/180,dy=(b[0]-a[0])*r,dx=(b[1]-a[1])*r;const h=Math.sin(dy/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dx/2)**2;return 12742000*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));}
function points(v,max=500){if(!Array.isArray(v)||v.length<2||v.length>max||v.some(x=>!Array.isArray(x)||x.length!==2||!x.every(n=>typeof n==='number'&&Number.isFinite(n))||Math.abs(x[0])>90||Math.abs(x[1])>180))throw new HttpError('invalid_geometry',422);return v;}
function method(req,expected){if(req.method!==expected)throw new HttpError('method_not_allowed',405);}
function guard(req){const cfg=config();return authenticate(req,cfg).then(user=>({cfg,user}));}
const S={HttpError,config,reply,error,request,rest,rpc,guard,points,hav,hash,method,requireUuid,requireSessionId,single,serviceHeaders};


const R=6371000,DEG=Math.PI/180;
function xyz(p,lat0){return [p[1]*DEG*R*Math.cos(lat0*DEG),p[0]*DEG*R];}
function near(a,b,lat0){const x=xyz(a,lat0),y=xyz(b,lat0);return Math.hypot(x[0]-y[0],x[1]-y[1]);}
function pointToPolyline(p,poly,lat0){let best=Infinity;const v=xyz(p,lat0);for(let i=1;i<poly.length;i++){
 const a=xyz(poly[i-1],lat0),b=xyz(poly[i],lat0),dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((v[0]-a[0])*dx+(v[1]-a[1])*dy)/Math.max(1,dx*dx+dy*dy)));
 best=Math.min(best,Math.hypot(v[0]-a[0]-t*dx,v[1]-a[1]-t*dy));if(best<2)break;
}return best;}
function checkpoints(poly,total){const count=Math.max(5,Math.min(300,Math.round(total/35)+1)),arcs=[0];for(let i=1;i<poly.length;i++)arcs.push(arcs.at(-1)+hav(poly[i-1],poly[i]));const p=[];let edge=1;
 for(let j=0;j<count;j++){let target=j*arcs.at(-1)/(count-1);while(edge<arcs.length-1&&arcs[edge]<target)edge++;
 const z=(target-arcs[edge-1])/Math.max(1e-8,arcs[edge]-arcs[edge-1]);p.push([poly[edge-1][0]+z*(poly[edge][0]-poly[edge-1][0]),poly[edge-1][1]+z*(poly[edge][1]-poly[edge-1][1])]);}
 return p;
}
function streamRows(stream){if(!stream||stream.gpsKept!==true||stream.timeMethod!=='elapsed'||!Array.isArray(stream.samples)||stream.samples.length<5||stream.samples.length>50000)throw new HttpError('verified_gps_missing',409);
 let previous=-1;return stream.samples.map((a,i)=>{if(!Array.isArray(a)||a.length!==9||!Number.isFinite(a[0])||a[0]<0||a[0]<=previous||!Number.isInteger(a[8])||![0,1].includes(a[8]))throw new HttpError('invalid_stream',409);previous=a[0];return {t:a[0],pos:Number.isFinite(a[2])&&Number.isFinite(a[3])?[a[2],a[3]]:null,break:a[8]===1};});}
function match(segment,stream,{tolerance=25,nearRoute=35,maxPassages=20}={}){
 const poly=points(segment.points),total=poly.slice(1).reduce((sum,p,i)=>sum+hav(poly[i],p),0);
 const sport=segment.sport;if(!['course','velo'].includes(sport)||!Number.isFinite(total)||total<200||total>155000)throw new HttpError('invalid_segment',422);
 const rows=streamRows(stream),lat0=poly[0][0],check=checkpoints(poly,total);
 const bounds={south:Math.min(...poly.map(x=>x[0]))-.003,north:Math.max(...poly.map(x=>x[0]))+.003,west:Math.min(...poly.map(x=>x[1]))-.003,east:Math.max(...poly.map(x=>x[1]))+.003};
 if(!rows.some(r=>r.pos&&r.pos[0]>=bounds.south&&r.pos[0]<=bounds.north&&r.pos[1]>=bounds.west&&r.pos[1]<=bounds.east))return [];
 const passes=[];let lastEnd=-1;
 for(let i=0;i<rows.length-5&&passes.length<maxPassages;i++){
  const start=rows[i];if(i<=lastEnd||!start.pos||near(start.pos,poly[0],lat0)>tolerance)continue;
  if(i>0&&rows[i-1].pos&&near(rows[i-1].pos,poly[0],lat0)<=tolerance&&rows[i-1].t>=start.t-90)continue; // one start per entry
  const deadline=Math.min(rows.length-1,i+25000),maxSeconds=Math.min(86400,total/(sport==='course'?.35:1)+300);
  for(let j=i+5;j<=deadline;j++){
   const last=rows[j];if(last.t-start.t>maxSeconds)break;
   if(!last.pos||near(last.pos,poly.at(-1),lat0)>tolerance)continue;
   const slice=rows.slice(i,j+1);if(slice.some((r,k)=>k>0&&(r.break||r.t-slice[k-1].t>90)))continue;
   if(slice.some((r,k)=>k>0&&r.pos&&slice[k-1].pos&&(near(r.pos,slice[k-1].pos,lat0)>160||near(r.pos,slice[k-1].pos,lat0)/(r.t-slice[k-1].t)>(sport==='course'?16:35))))continue;
   const gps=slice.filter(r=>r.pos);if(gps.length<5||gps.length/slice.length<.8)continue;
   let traveled=0;for(let k=1;k<gps.length;k++)traveled+=hav(gps[k-1].pos,gps[k].pos);
   if(traveled<.7*total||traveled>1.5*total+70)continue;
   let allowed=0,streak=0,maxStreak=0;for(const row of gps){if(pointToPolyline(row.pos,poly,lat0)<=nearRoute){allowed++;streak=0;}else{streak++;maxStreak=Math.max(maxStreak,streak);}}
   if(allowed/gps.length<.88||maxStreak>4)continue;
   let cursor=0,covered=true;
   for(const target of check){let found=false;for(let k=cursor;k<gps.length;k++){if(near(gps[k].pos,target,lat0)<=tolerance){cursor=k;found=true;break;}}if(!found){covered=false;break;}}
   if(!covered)continue;
   const elapsed=Math.round(last.t-start.t);if(elapsed<4||elapsed>86400)continue;
   passes.push({startSeconds:start.t,endSeconds:last.t,seconds:elapsed,sampleCount:gps.length});lastEnd=j; i=j;break;
  }
 }
 return passes;
}
const M={match,streamRows,near,pointToPolyline,checkpoints};

export default async function handler(req,res){
 try{
  S.method(req,'POST');const body=typeof req.body==='string'?JSON.parse(req.body):req.body;
  if(!body||typeof body!=='object'||Array.isArray(body)||JSON.stringify(body).length>1200)throw new S.HttpError('invalid_request',400);
  const activityId=S.requireSessionId(body.sessionId),singleSegment=body.segmentId?S.requireUuid(body.segmentId):'';
  const {cfg,user}=await S.guard(req);
  const sessions=await S.rest(cfg,'sessions',{id:'eq.'+activityId,user_id:'eq.'+user,select:'id,user_id,source,session_payload',limit:1});
  const session=sessions?.[0],meta=session?.session_payload||{};
  if(!session||session.source!=='direct_import'||meta.source!=='direct_import'||meta.provenance?.kind!=='original_device_file'||meta.provenance?.originalDeviceFile!==true||meta.importFingerprint!==meta.provenance?.fileSha256)throw new S.HttpError('activity_missing',404);
  const sport=String(meta.discipline||meta.sport||'');if(!['course','velo'].includes(sport))throw new S.HttpError('unsupported_sport',422);
  if(meta.trainer===true||meta.isIndoor===true||/virtual|indoor|zwift|rouvy/i.test(String(meta.sport_type||'')+' '+String(meta.terrain||'')))throw new S.HttpError('indoor_activity',422);
  const rows=await S.rest(cfg,'dopamine_activity_streams',{session_id:'eq.'+activityId,user_id:'eq.'+user,select:'user_id,session_id,stream,route_polyline,route_point_count,file_sha256,import_format,updated_at',limit:1});
  const source=rows?.[0],stream=source?.stream;
  if(!source||source.file_sha256!==meta.importFingerprint||!source.route_polyline||source.route_point_count<2||!stream||stream.fileSha256!==source.file_sha256||stream.gpsKept!==true||stream.format!==source.import_format)throw new S.HttpError('verified_gps_missing',409);
  M.streamRows(stream);
  const filters={is_active:'eq.true',review_status:'eq.approved',sport:'eq.'+sport,select:'id,title,sport,points,distance_m,updated_at',limit:singleSegment?1:200};
  if(singleSegment)filters.id='eq.'+singleSegment;
  const segments=await S.rest(cfg,'dopamine_community_segments',filters);
  if(singleSegment&&!segments?.length)throw new S.HttpError('segment_not_accessible',404);
  let matched=[],considered=0;
  for(const seg of segments||[]){
   if(!['course','velo'].includes(seg.sport)||!Array.isArray(seg.points)||seg.points.length<2||seg.points.length>500)continue;
   considered++;
   let passages;try{passages=M.match(seg,stream);}catch(e){if(e instanceof S.HttpError)continue;throw e;}
   if(!passages.length&& !singleSegment)continue;
   const verified=await S.rpc(cfg,'dcs_record_server_passages_v22',{
    p_segment:seg.id,p_athlete:user,p_activity:Number(activityId),p_file_sha256:source.file_sha256,
    p_segment_updated_at:seg.updated_at,p_stream_updated_at:source.updated_at,p_passages:passages,p_algorithm:'server_full_shape_v1'
   });
   for(const pass of (verified?.matches||[]))matched.push({segmentId:seg.id,segmentTitle:seg.title||'Segment',effortId:pass.effortId||null,passageIndex:pass.passageIndex,elapsedSeconds:pass.seconds,status:pass.status,consentPublic:false});
  }
  return S.reply(res,200,{ok:true,activityId,matched,checkedSegments:considered,limited:!singleSegment&&(segments?.length||0)>=200,privateByDefault:true});
 }catch(e){if(e instanceof SyntaxError)return S.error(res,new S.HttpError('invalid_json',400));return S.error(res,e);}
}
