// Fixed public map cells. Never accept arbitrary queries, account IDs or GPS tracks.
export default async function terrain(req,res){
 if(req.query?.layers!=='fr')return osm(req,res);
 let status=503;
 const captured={status(s){status=s;return this},json(x){return x},setHeader(){}};
 // Validate before launching either upstream.
 const check=await osm(req,captured,true);
 if(typeof check!=='string')return res.status(status).json(check);
 const [base,extra]=await Promise.all([osm(req,captured),roadsIGN(check).catch(()=>[])]);
 const usedOSM=Array.isArray(base.ways);
 if(!usedOSM&&!extra.length)return res.status(status).json(base);
 const ways=usedOSM?base.ways:[];
 let out={cell:req.query.cell,ways:ways.concat(extra),osm:usedOSM,ign:extra.length>0};
 if(Buffer.byteLength(JSON.stringify(out))>3800000)out={cell:req.query.cell,ways,osm:usedOSM,ign:false};
 if(!out.ways.length&&!usedOSM)return res.status(413).json({error:'dense'});
 res.setHeader('Cache-Control',usedOSM?'public, max-age=3600, s-maxage=86400':'public, max-age=300, s-maxage=900');
 return res.status(200).json(out)
}
async function osm(req,res,validateOnly=false){
 const fail=(status,error)=>res.status(status).json({error});
 if(req.method!=='GET')return fail(405,'method');
 if(req.headers?.['sec-fetch-site']==='cross-site')return fail(403,'origin');
 const {cell}=req.query||{};
 if(typeof cell!=='string'||! /^-?\d{1,4}_-?\d{1,4}$/.test(cell))return fail(400,'cell');
 const [i,j]=cell.split('_').map(Number);
 if(i< -1800||i>1799||j< -3600||j>3599||cell!==i+'_'+j)return fail(400,'cell');
 const area=[Math.max(-90,i/20-.002),Math.max(-180,j/20-.002),Math.min(90,(i+1)/20+.002),Math.min(180,(j+1)/20+.002)].map(x=>x.toFixed(3)).join(',');
 if(validateOnly)return area;
 const data='[out:json][timeout:15][maxsize:32000000];way["highway"]["highway"!~"^(construction|proposed)$"]('+area+');out body geom('+area+');';
 try{
 let json,last=503,reason='overpass';
 for(const url of ['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter']){
  try{
   const r=await fetch(url,{method:'POST',headers:{'User-Agent':'ALaDopamine/10.05 (+https://dopamine-teal.vercel.app/)'},body:new URLSearchParams({data}),redirect:'error',signal:AbortSignal.timeout(req.query?.layers==='fr'?3850:9000)});
   if(!r.ok){
    if(r.status===429)return fail(429,'overpass');
    if(r.status===400)return fail(502,'query');
    last=503;reason='overpass';continue
   }
   const result=await r.json();
   if(result.remark||!Array.isArray(result.elements)){last=503;reason='incomplete';continue}
   json=result;break
  }catch(e){last=e.name==='TimeoutError'?504:502;reason='overpass'}
 }
 if(!json)return fail(last,reason);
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
// Fixed 0.05° grid only. Query metropolitan France, never forward a private track.
async function roadsIGN(area){
 const [south,west,north,east]=area.split(',').map(Number);
 if(north<41||south>51.5||east< -5.6||west>10)return [];
 const x=v=>6378137*v*Math.PI/180,y=v=>6378137*Math.log(Math.tan(Math.PI/4+v*Math.PI/360));
 const q=new URLSearchParams({SERVICE:'WFS',VERSION:'2.0.0',REQUEST:'GetFeature',TYPENAMES:'BDTOPO_V3:troncon_de_route',
 BBOX:[x(west),y(south),x(east),y(north),'EPSG:3857'].join(','),SRSNAME:'EPSG:4326',OUTPUTFORMAT:'application/json',COUNT:'3500'});
 const res=await fetch('https://data.geopf.fr/wfs/ows?'+q,{redirect:'error',signal:AbortSignal.timeout(7200)});
 if(!res.ok)throw Error('IGN '+res.status);
 let size=0;const chunks=[];
 for await(const part of res.body){size+=part.byteLength;if(size>14000000)throw Error('dense');chunks.push(part)}
 const {features,numberMatched}=JSON.parse(Buffer.concat(chunks).toString('utf8'));
 if(!Array.isArray(features)||numberMatched>features.length||features.length>=3500)throw Error('incomplete');
 const ways=[];let points=0;
 for(const {properties:p,geometry:g} of features){
  if(!g||!p||/projet|construction|détruit/i.test(p.etat_de_l_objet||''))continue;
  const n=String(p.nature||'').trim();
  const surface=/^Route à [12] chaussée|^Bretelle$|^Rond-point$/i.test(n)?'paved':/^Route empierrée$/i.test(n)?'gravel':/^(Chemin|Sentier)$/i.test(n)?'unpaved':'';
  if(!surface)continue;
  for(const coords of g.type==='MultiLineString'?g.coordinates:g.type==='LineString'?[g.coordinates]:[]){
   if(coords.length<2||!coords.every(([a,b])=>Number.isFinite(a)&&Number.isFinite(b)&&a>=-7&&a<=12&&b>=40&&b<=53))continue;
   if((points+=coords.length)>70000)throw Error('dense');
   ways.push([surface,coords.map(([lon,lat])=>[+lat.toFixed(6),+lon.toFixed(6)]),'ign'])
  }
 }
 return ways
}
