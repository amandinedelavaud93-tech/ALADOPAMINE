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


// Equidistant positions along the *polyline*, not a straight departure-arrival line.
function sample(pointsInput,maxCount=400){
 const p=points(pointsInput,500);let cumulative=[0];for(let i=1;i<p.length;i++)cumulative.push(cumulative[i-1]+hav(p[i-1],p[i]));
 const total=cumulative.at(-1);if(total<1||total>250000)throw new HttpError('invalid_segment_distance',422);
 const n=Math.max(2,Math.min(maxCount,Math.ceil(total/30)+1));const out=[];let edge=1;
 for(let j=0;j<n;j++){
  const target=j===n-1?total:j*total/(n-1);while(edge<cumulative.length-1&&cumulative[edge]<target)edge++;
  const left=cumulative[edge-1],right=cumulative[edge],fraction=right>left?(target-left)/(right-left):0;
  out.push([+(p[edge-1][0]+fraction*(p[edge][0]-p[edge-1][0])).toFixed(7),+(p[edge-1][1]+fraction*(p[edge][1]-p[edge-1][1])).toFixed(7)]);
 }
 return {coords:out,total};
}
function median(values){const a=[...values].sort((a,b)=>a-b);return a[(a.length-1)>>1];}
function profile(coords,total,elevations){
 if(elevations.length!==coords.length||elevations.some(v=>!Number.isFinite(v)||v<-500||v>10000))throw new HttpError('elevation_unavailable_here',422);
 const n=elevations.length,smoothed=elevations.map((_,i)=>median(elevations.slice(Math.max(0,i-2),Math.min(n,i+3))));
 // Median smoothing reduces spikes; count gradual slopes rather than dropping every sub-2m step.
 let ascent=0,descent=0,up=0,down=0;
 const span=total/Math.max(1,n-1);
 for(let i=1;i<n;i++){
  const dz=smoothed[i]-smoothed[i-1];if(Math.abs(dz)>=.5){if(dz>0)ascent+=dz;else descent-=dz;}
  if(i>=2){const delta=smoothed[i]-smoothed[i-2];const grade=100*delta/(2*span);up=Math.max(up,grade);down=Math.min(down,grade);}
 }
 const originalStart=+smoothed[0].toFixed(1),originalEnd=+smoothed.at(-1).toFixed(1);
 return {points:smoothed.map((z,i)=>[Math.round(i*total/(n-1)),+z.toFixed(2)]),ascent_m:Math.round(ascent),descent_m:Math.round(descent),alt_start_m:originalStart,alt_end_m:originalEnd,alt_min_m:+Math.min(...smoothed).toFixed(1),alt_max_m:+Math.max(...smoothed).toFixed(1),grade_net_pct:+(100*(originalEnd-originalStart)/total).toFixed(2),grade_max_up_pct:+up.toFixed(1),grade_max_down_pct:+down.toFixed(1),method:'IGN RGE ALTI, median 5 points, seuil de pas 0,5m',sample_count:n,sampling_m:+span.toFixed(1)};
}
const E={sample,profile};

export default async function handler(req,res){
 try{
  S.method(req,'GET');const id=S.requireUuid(req.query?.id);const {cfg,user}=await S.guard(req);
  const result=await S.rest(cfg,'dopamine_community_segments',{id:'eq.'+id,select:'id,created_by,is_active,review_status,points,elevation_profile',limit:1});
  const seg=Array.isArray(result)?result[0]:null;
  if(!seg||seg.is_active!==true||(seg.review_status!=='approved'&&seg.created_by!==user))throw new S.HttpError('segment_not_accessible',404);
  // Don't transmit a private/pending segment to the third-party IGN API.
  if(seg.review_status!=='approved')throw new S.HttpError('segment_waiting_approval',409);
  const data=await resolve980(cfg,id,seg.points,req.query?.refresh==='1');
  return S.reply(res,200,{ok:true,...data});
 }catch(e){return S.error(res,e);}
}
export function reverse980(p,h){
 const length=p.points.at(-1)[0],neg=n=>Number.isFinite(n)?-n:null;
 return {...p,points:[...p.points].reverse().map(([d,z])=>[length-d,z]),ascent_m:p.descent_m,descent_m:p.ascent_m,
 alt_start_m:p.alt_end_m,alt_end_m:p.alt_start_m,grade_net_pct:neg(p.grade_net_pct),
 grade_max_up_pct:neg(p.grade_max_down_pct),grade_max_down_pct:neg(p.grade_max_up_pct),
 geometry_sha256:h,reversed:true};
}
export async function resolve980(cfg,id,points,force=false){
 const coords=S.points(points),geoHash=S.hash(coords),other=S.hash([...coords].reverse());
 let cacheAvailable=true,p;
 if(!force){
 try{
 const list=await S.rest(cfg,'dopamine_segment_elevation_cache',{geometry_sha256:'in.('+geoHash+','+other+')',select:'segment_id,geometry_sha256,profile',order:'calculated_at.desc',limit:50});
 const valid=list.filter(x=>x.profile?.points?.length>1&&x.profile.geometry_sha256===x.geometry_sha256&&x.profile.source==='IGN RGE ALTI');
 const exact=valid.find(x=>x.geometry_sha256===geoHash);
 if(exact?.segment_id===id)return {profile:exact.profile,source:'IGN RGE ALTI',stored:true};
 const rev=valid.find(x=>x.geometry_sha256===other);
 p=exact?.profile||(rev?reverse980(rev.profile,geoHash):null);
 }catch(e){if(e.code!=='database_schema_missing')throw e;cacheAvailable=false}
 }
 if(!p){
  const sampled=E.sample(coords,400),url='https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json';
  const body={lon:sampled.coords.map(x=>x[1]).join('|'),lat:sampled.coords.map(x=>x[0]).join('|'),resource:'ign_rge_alti_wld',delimiter:'|',indent:'false',measures:'false',zonly:'true'};
  const remote=await S.request(url,{method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify(body)},11000);
  if(!remote.ok)throw new S.HttpError('ign_temporarily_unavailable',503);
  const payload=await remote.json().catch(()=>null);const elevations=payload?.elevations;
  if(!Array.isArray(elevations)||elevations.length!==sampled.coords.length)throw new S.HttpError('ign_unexpected_response',503);
  const values=elevations.map(x=>typeof x==='number'?x:x?.z);p={...E.profile(sampled.coords,sampled.total,values),geometry_sha256:geoHash,source:'IGN RGE ALTI',computed_at:new Date().toISOString()};
 }
  let stored=false;
  // Optional non-invasive cache: never change the community segment's updated_at,
  // which is used by GPS homology verification to detect geometry revisions.
  if(cacheAvailable){try{await S.rest(cfg,'dopamine_segment_elevation_cache',{}, {method:'POST',headers:{'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},body:JSON.stringify({segment_id:id,geometry_sha256:geoHash,profile:p,source:'IGN RGE ALTI',calculated_at:new Date().toISOString()})});stored=true;}catch(e){console.warn('[elevation] cache unavailable',e.code);}}
  return {profile:p,source:'IGN RGE ALTI',stored};
}
