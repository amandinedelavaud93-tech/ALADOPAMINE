import {createHash} from 'node:crypto';
import tile from './terrain998.mjs';
const table='dcs_surface_v1000',view='dcs_public_segments_v980?select=points&id=eq.',filter='&review_status=eq.approved&is_active=eq.true';
const cutoff=()=>new Date(Date.now()-30*86400000).toISOString();
function route(points){
 if(!Array.isArray(points)||points.length<2||points.length>20000||!points.every(p=>Array.isArray(p)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&Math.abs(p[0])<90&&Math.abs(p[1])<180))return null;
 const a=points.map(p=>p.slice(0,2)),b=[...a].reverse(),path=JSON.stringify(a)<JSON.stringify(b)?a:b;
 const hash=createHash('sha256').update('osm-ign14:'+JSON.stringify(path)).digest('hex');
 return {hash,path}
}
async function rest(cfg,path,opts={},token){
 const headers={apikey:cfg.key,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'};
 if(token||cfg.key.startsWith('eyJ'))headers.Authorization=token||'Bearer '+cfg.key;
 const r=await fetch(cfg.url+path,{...opts,headers,cache:'no-store',redirect:'error',signal:AbortSignal.timeout(4500)});
 if(!r.ok)throw Error('db');
 return opts.method?true:r.json()
}
const db=(c,p,o)=>rest(c,'/rest/v1/'+p,o);
async function lookup(cfg,hashes){
 return db(cfg,table+'?select=route_hash,metres&route_hash=in.('+hashes.join(',')+')&calculated_at=gte.'+cutoff())
}
async function calculate(cfg,{hash,path},limit){
 const cells=new Set(path.map(p=>Math.floor(p[0]*20)+'_'+Math.floor(p[1]*20)));
 if(cells.size>limit)return null;
 const ways=[];let count=0;
 for(const cell of cells){
  if(ways.length)await new Promise(r=>setTimeout(r,1100));
  const result=await tile({method:'GET',query:{cell,layers:'fr'}},{status(n){this.code=n;return this},json(x){return this.code===200?x:null},setHeader(){}});
  if(!result?.ways)throw Error('map');
  for(const [surface,list,provider] of result.ways){
   if((count+=list.length)>240000)return null;
   ways.push({ign:provider==='ign',tags:{surface},geometry:list.map(([lat,lon])=>({lat,lon}))})
  }
 }
 const {m}=match(path,ways,true);
 if(!m.slice(0,8).some(v=>v>0))return {m,cacheUnavailable:true};
 const stored=await db(cfg,table,{method:'POST',body:JSON.stringify({route_hash:hash,metres:m,calculated_at:new Date().toISOString()})}).catch(()=>false);
 if(stored)await db(cfg,table+'?calculated_at=lt.'+cutoff(),{method:'DELETE'}).catch(()=>{});
 return {m,shared:false,cacheUnavailable:!stored}
}
export default async function handler(req,res){
 res.setHeader('Cache-Control','private, no-store');
 const fail=(n,error='surface')=>res.status(n).json({error});
 const {SUPABASE_URL:url,SUPABASE_ANON_KEY:anon}=process.env;
 const key=process.env.SUPABASE_SECRET_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 const token=req.headers?.authorization,id=req.query?.id;
 if(req.method!=='GET'||typeof id!=='string'||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id))return fail(400);
 if(!url||!anon||!key)return fail(503,'config');
 if(!/^Bearer [\w.-]+$/.test(token||''))return fail(401);
 const cfg={url:url.replace(/\/$/,''),key},client={...cfg,key:anon};
 try{
  if(!(await rest(client,'/auth/v1/user',{},token).catch(()=>null))?.id)return fail(401);
  const rows=await rest(client,'/rest/v1/'+view+id+filter,{},token);
  const data=route(rows[0]?.points);if(!data)return fail(404);
  const [hit]=await lookup(cfg,[data.hash]).catch(()=>[]);
  if(hit)return res.status(200).json({m:hit.metres,shared:true});
  const result=await calculate(cfg,data,4);
  return result?res.status(200).json(result):fail(413)
 }catch{return fail(502)}
}
// Invoked internally by the authenticated scheduler, never with a client supplied route.
export async function warm14(cfg){
 // Read one page per invocation. Fair rotation even when scheduled once a day.
 const base='dcs_public_segments_v980?select=points'+filter+'&order=id&limit=16';
 const headers={apikey:cfg.key,Prefer:'count=exact'};
 if(cfg.key.startsWith('eyJ'))headers.Authorization='Bearer '+cfg.key;
 const count=await fetch(cfg.url+'/rest/v1/dcs_public_segments_v980?select=id'+filter,{method:'HEAD',headers,signal:AbortSignal.timeout(3500),redirect:'error',cache:'no-store'});
 if(!count.ok)throw Error('db');
 const total=Number(count.headers.get('content-range')?.split('/')[1]);
 if(!Number.isFinite(total))throw Error('count');
 if(!total)return 'empty';
 const now=Date.now(),page=(Math.floor(now/86400000)+(Math.floor(now/60000)%1440))%Math.ceil(total/16);
 const rows=await db(cfg,base+'&offset='+page*16);
 const routes=rows.map(r=>route(r.points)).filter(Boolean);
 if(!routes.length)return 'empty';
 const hits=await lookup(cfg,routes.map(r=>r.hash));
 const pending=routes.filter(r=>!hits.some(h=>h.route_hash===r.hash));
 if(!pending.length)return 'ready';
 const choice=pending[Math.floor(Math.random()*pending.length)];
 const x=await calculate(cfg,choice,2);
 return !x?'wide':x.cacheUnavailable?'incomplete':'saved'
}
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
 if(!len)continue;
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
