// Fixed public map cells. Never accept arbitrary queries, account IDs or GPS tracks.
export default async function terrain(req,res){
 const fail=(status,error)=>res.status(status).json({error});
 if(req.method!=='GET')return fail(405,'method');
 if(req.headers?.['sec-fetch-site']==='cross-site')return fail(403,'origin');
 const {cell}=req.query||{};
 if(typeof cell!=='string'||! /^-?\d{1,4}_-?\d{1,4}$/.test(cell))return fail(400,'cell');
 const [i,j]=cell.split('_').map(Number);
 if(i< -1800||i>1799||j< -3600||j>3599||cell!==i+'_'+j)return fail(400,'cell');
 const area=[Math.max(-90,i/20-.002),Math.max(-180,j/20-.002),Math.min(90,(i+1)/20+.002),Math.min(180,(j+1)/20+.002)].map(x=>x.toFixed(3)).join(',');
 const data='[out:json][timeout:15][maxsize:32000000];way["highway"]["highway"!~"^(construction|proposed)$"]('+area+');out body geom('+area+');';
 try{
 const r=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',headers:{'User-Agent':'ALaDopamine/9.98 (+https://dopamine-teal.vercel.app/)'},body:new URLSearchParams({data}),signal:AbortSignal.timeout(21000)});
 if(!r.ok)return fail(r.status===429?429:503,'overpass');
 const json=await r.json();if(json.remark||!Array.isArray(json.elements))return fail(503,'incomplete');
 const ways=[];let count=0;
 for(const way of json.elements){
 let path=[];
 function end(){if(path.length>=2)ways.push([String(way.tags?.surface||'').slice(0,40),path]);path=[]}
 for(const p of way.geometry||[]){
 if(!p||!Number.isFinite(p.lat)||!Number.isFinite(p.lon)){end();continue}
 if(++count>95000)return fail(413,'dense');
 path.push([p.lat,p.lon])
 }
 end()
 }
 const out={cell,ways};
 if(Buffer.byteLength(JSON.stringify(out))>3800000)return fail(413,'dense');
 res.setHeader('Cache-Control','public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400');
 return res.status(200).json(out)
 }catch(e){return fail(e.name==='TimeoutError'?504:502,'overpass')}
}
