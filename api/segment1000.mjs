import {createHash} from 'node:crypto';
import tile from './terrain998.mjs';
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const fail=n=>res.status(n).json({error:'surface'});
 const {SUPABASE_URL:url,SUPABASE_ANON_KEY:anon}=process.env;
 const service=process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
 const token=req.headers?.authorization,id=req.query?.id;
 if(req.method!=='GET'||typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))return fail(400);
 if(!url||!anon||!service)return fail(503);
 if(!/^Bearer [\w.-]+$/.test(token||''))return fail(401);
 const db=async(path,key,auth,options={})=>fetch(url.replace(/\/$/,'')+path,{...options,headers:{apikey:key,...(auth?{Authorization:auth}:{}),'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},redirect:'error',signal:AbortSignal.timeout(6000)});
 try{
 const auth=await db('/auth/v1/user',anon,token);if(!auth.ok||!(await auth.json()).id)return fail(401);
 const r=await db('/rest/v1/dcs_public_segments_v8?select=points&id=eq.'+id+'&review_status=eq.approved&is_active=eq.true',anon,token);
 if(!r.ok)return fail(403);
 const pts=(await r.json())[0]?.points;
 if(!Array.isArray(pts)||pts.length<2||pts.length>20000||!pts.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])))return fail(404);
 const a=pts.map(p=>p.slice(0,2)),b=[...a].reverse(),path=JSON.stringify(a)<JSON.stringify(b)?a:b;
 const hash=createHash('sha256').update('1:'+JSON.stringify(path)).digest('hex');
 const table='/rest/v1/dcs_surface_v1000',key=service.startsWith('sb_secret_')?null:'Bearer '+service;
 const cutoff=new Date(Date.now()-30*86400000).toISOString();
 const read=await db(table+'?select=metres&route_hash=eq.'+hash+'&calculated_at=gte.'+cutoff,service,key);
 if(!read.ok)return fail(503);
 const hit=(await read.json())[0];
 if(hit)return res.status(200).json({m:hit.metres,shared:true});
 const cells=new Set(path.map(p=>Math.floor(p[0]*20)+'_'+Math.floor(p[1]*20)));
 if(cells.size>4)return fail(413);
 const ways=[];let count=0;
 for(const cell of cells){
 if(ways.length)await new Promise(r=>setTimeout(r,1200));
 const out=await tile({method:'GET',query:{cell}},{status(n){this.code=n;return this},json(x){return this.code===200?x:null},setHeader(){}});
 if(!out)return fail(503);
 for(const [surface,list] of out.ways){
 if((count+=list.length)>180000)return fail(413);
 ways.push({tags:{surface},geometry:list.map(([lat,lon])=>({lat,lon}))})
 }
 }
 const {m}=match(path,ways);
 if(m.slice(0,8).some(v=>v>0)){
 const write=await db(table,service,key,{method:'POST',body:JSON.stringify({route_hash:hash,metres:m,calculated_at:new Date().toISOString()})});
 if(!write.ok)return fail(503);
 await db(table+'?calculated_at=lt.'+cutoff,service,key,{method:'DELETE'}).catch(()=>{});
 }
 return res.status(200).json({m,shared:false})
 }catch{return fail(502)}
}

const palette=[
 ['Bitume','#54baff'],['Gravier','#e8b060'],['Terre','#eb8358'],['Pavés','#bc97ff'],['Sable','#ffe29b'],['Autre revêtu','#57dfc2'],['Autre non revêtu','#82dc6b'],['Autre','#eb99c6'],['Inconnu','#8394a7']
];
const classify=v=>{
 if(!v||/^(unknown|yes|no|undefined)$/.test(v)||v.includes(';'))return 8;
 const i=[/^asphalt$/, /^(fine_gravel|gravel|pebblestone)$/, /^(ground|earth|dirt|mud|clay)$/, /^(paving_stones|sett|unhewn_cobblestone|cobblestone)(:.*)?$/, /^sand$/, /^(paved|concrete|chipseal)(:.*)?$/, /^(unpaved|compacted|grass|rock|woodchips|grass_paver|stones)$/].findIndex(x=>x.test(v));return i<0?7:i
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
function match(points,ways){
 const project=frame(points),path=points.map(p=>project(...p)),grid=new Map(),lengths=palette.map(()=>0),runs=[];
 const cell=n=>Math.floor(n/40),key=(x,y)=>x+','+y;
 let edges=0;
 for(const way of ways){
 const type=classify(way.tags?.surface);
 let last=null;
 for(const p of way.geometry||[]){
 if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)){last=null;continue}
 const curr=project(p.lat,p.lon);
 if(last){
 const [a,b]=last,[c,h]=curr,dx=c-a,dy=h-b,len=Math.hypot(dx,dy);
 if(len>0&&len<2000){
 const edge={a,b,dx,dy,len,type};
 for(let i=cell(Math.min(a,c)-18);i<=cell(Math.max(a,c)+18);i++)for(let j=cell(Math.min(b,h)-18);j<=cell(Math.max(b,h)+18);j++){
 if(++edges>900000)throw Error('Zone trop dense pour une estimation locale.');
 const k=key(i,j);if(!grid.has(k))grid.set(k,[]);grid.get(k).push(edge)
 }
 }
 }
 last=curr
 }
 }
 function nearest(x,y,dx,dy,len){
 let best=18,second=Infinity,kind=8;
 for(const e of grid.get(key(cell(x),cell(y)))||[]){
 const u=Math.min(1,Math.max(0,((x-e.a)*e.dx+(y-e.b)*e.dy)/(e.len*e.len)));
 const angle=Math.min(1,Math.abs(dx*e.dx+dy*e.dy)/(len*e.len));
 const score=Math.hypot(x-e.a-u*e.dx,y-e.b-u*e.dy)+6*(1-angle);
 if(score<best){if(e.type!==kind)second=best;best=score;kind=e.type}
 else if(kind!==e.type)second=Math.min(second,score)
 }
 return second-best<2?8:kind
 }
 let sum=0;
 for(let i=1;i<path.length;i++){
 const [x,y]=path[i-1],[a,b]=path[i],dx=a-x,dy=b-y,len=Math.hypot(dx,dy);
 if(!len)continue;
 sum+=len;if(sum>350000)throw Error('Tracé trop long ou interrompu.');
 const count=Math.ceil(len/15);
 for(let j=0;j<count;j++){
 const mid=(j+.5)/count,k=len>250?8:nearest(x+dx*mid,y+dy*mid,dx,dy,len);
 lengths[k]+=len/count;
 const end=i-1+(j+1)/count;if(runs.at(-1)?.[0]===k)runs.at(-1)[1]=end;else runs.push([k,end])
 }
 }
 if(!sum)throw Error('Tracé incomplet.');
 return {m:lengths,runs}
}
