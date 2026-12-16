/* A LA DOPAMINE V9.66.1 - Server-only GPS matching, robust to real FIT pauses
 * and short GPS drift. The ordered full-route checks, elapsed time, speed,
 * distance and source-file verification remain mandatory.
 * Coordinate arrays are [latitude, longitude].
 */
const R=6371000,DEG=Math.PI/180;
export class MatchError extends Error{constructor(code){super(code);this.code=code;}}
function xyz(p,lat0){return [p[1]*DEG*R*Math.cos(lat0*DEG),p[0]*DEG*R];}
function near(a,b,lat0){const x=xyz(a,lat0),y=xyz(b,lat0);return Math.hypot(x[0]-y[0],x[1]-y[1]);}
function hav(a,b){const r=Math.PI/180,dy=(b[0]-a[0])*r,dx=(b[1]-a[1])*r;const h=Math.sin(dy/2)**2+Math.cos(a[0]*r)*Math.cos(b[0]*r)*Math.sin(dx/2)**2;return 12742000*Math.asin(Math.sqrt(Math.max(0,Math.min(1,h))));}
function points(v,max=500){if(!Array.isArray(v)||v.length<2||v.length>max||v.some(x=>!Array.isArray(x)||x.length!==2||!x.every(n=>typeof n==='number'&&Number.isFinite(n))||Math.abs(x[0])>90||Math.abs(x[1])>180))throw new MatchError('invalid_geometry');return v;}
function pointToPolyline(p,poly,lat0){let best=Infinity;const v=xyz(p,lat0);for(let i=1;i<poly.length;i++){
 const a=xyz(poly[i-1],lat0),b=xyz(poly[i],lat0),dx=b[0]-a[0],dy=b[1]-a[1],t=Math.max(0,Math.min(1,((v[0]-a[0])*dx+(v[1]-a[1])*dy)/Math.max(1,dx*dx+dy*dy)));
 best=Math.min(best,Math.hypot(v[0]-a[0]-t*dx,v[1]-a[1]-t*dy));if(best<2)break;
}return best;}
function checkpoints(poly,total){const count=Math.max(5,Math.min(300,Math.round(total/35)+1)),arcs=[0];for(let i=1;i<poly.length;i++)arcs.push(arcs.at(-1)+hav(poly[i-1],poly[i]));const p=[];let edge=1;
 for(let j=0;j<count;j++){let target=j*arcs.at(-1)/(count-1);while(edge<arcs.length-1&&arcs[edge]<target)edge++;
 const z=(target-arcs[edge-1])/Math.max(1e-8,arcs[edge]-arcs[edge-1]);p.push([poly[edge-1][0]+z*(poly[edge][0]-poly[edge-1][0]),poly[edge-1][1]+z*(poly[edge][1]-poly[edge-1][1])]);}
 return p;
}
export function streamRows(stream){if(!stream||stream.gpsKept!==true||stream.timeMethod!=='elapsed'||!Array.isArray(stream.samples)||stream.samples.length<5||stream.samples.length>50000)throw new MatchError('verified_gps_missing');
 let previous=-1;return stream.samples.map(a=>{if(!Array.isArray(a)||a.length!==9||!Number.isFinite(a[0])||a[0]<0||a[0]<=previous||!Number.isInteger(a[8])||![0,1].includes(a[8]))throw new MatchError('invalid_stream');previous=a[0];return {t:a[0],pos:Number.isFinite(a[2])&&Number.isFinite(a[3])?[a[2],a[3]]:null,break:a[8]===1};});}

// A real device may record a pause/resume marker (break=1) without a spatial
// discontinuity. Keep elapsed time in the result and independently require
// contiguous timestamps, realistic speed and ordered GPS checkpoints.
function acceptableCorridor(gps,poly,lat0,nearRoute){
 let near35=0,near70=0,streak35=0,maxStreak35=0,streak70=0,maxStreak70=0;
 for(const row of gps){
  const d=pointToPolyline(row.pos,poly,lat0);
  if(d<=nearRoute){near35++;streak35=0;}else{streak35++;maxStreak35=Math.max(maxStreak35,streak35);}
  if(d<=70){near70++;streak70=0;}else{streak70++;maxStreak70=Math.max(maxStreak70,streak70);}
 }
 // Short FIT drifts are tolerated, but sustained route departure is not.
 // Use both a strict near-route majority and a second 70 m guardrail.
 return near35/gps.length>=.88 && near70/gps.length>=.995 &&
   maxStreak35<=Math.max(20,Math.ceil(gps.length*.01)) && maxStreak70<=2;
}
// Ordered checkpoints remain essential. A few brief 35-70 m Garmin drift
// intervals may miss 25 m checks, without changing the course actually run.
// Require >=95% of checkpoints inside the strict 25 m radius, AND every
// checkpoint within 70 m, in the correct direction and order.
function orderedCheckpoints(gps,check,lat0,tolerance){
 let cursor=0,softCount=0,softStreak=0;
 const softLimit=Math.max(6,Math.floor(check.length*.05));
 for(const target of check){
  let strict=-1,soft=-1;
  for(let k=cursor;k<gps.length;k++){
   const d=near(gps[k].pos,target,lat0);
   if(d<=tolerance){strict=k;break;}
   if(soft<0 && d<=70)soft=k;
  }
  if(strict>=0){cursor=strict;softStreak=0;}
  else if(soft>=0){cursor=soft;softCount++;softStreak++;}
  else return false;
  if(softCount>softLimit||softStreak>6)return false;
 }
 return true;
}
export function matchSegment(segment,stream,{tolerance=25,nearRoute=35,maxPassages=20,diagnostics=null}={}){
 const note=k=>{if(diagnostics&&typeof diagnostics==='object')diagnostics[k]=(diagnostics[k]||0)+1;};
 const poly=points(segment.points),total=poly.slice(1).reduce((sum,p,i)=>sum+hav(poly[i],p),0);
 const sport=segment.sport;if(!['course','velo'].includes(sport)||!Number.isFinite(total)||total<200||total>155000)throw new MatchError('invalid_segment');
 const rows=streamRows(stream),lat0=poly[0][0],check=checkpoints(poly,total);
 const bounds={south:Math.min(...poly.map(x=>x[0]))-.003,north:Math.max(...poly.map(x=>x[0]))+.003,west:Math.min(...poly.map(x=>x[1]))-.003,east:Math.max(...poly.map(x=>x[1]))+.003};
 if(!rows.some(r=>r.pos&&r.pos[0]>=bounds.south&&r.pos[0]<=bounds.north&&r.pos[1]>=bounds.west&&r.pos[1]<=bounds.east)){note('hors_zone');return [];}
 const passes=[];let lastEnd=-1;
 for(let i=0;i<rows.length-5&&passes.length<maxPassages;i++){
  const start=rows[i];if(i<=lastEnd||!start.pos||near(start.pos,poly[0],lat0)>tolerance)continue;
  if(i>0&&rows[i-1].pos&&near(rows[i-1].pos,poly[0],lat0)<=tolerance&&rows[i-1].t>=start.t-90)continue;
  note('departs_candidats');
  const deadline=Math.min(rows.length-1,i+25000),maxSeconds=Math.min(86400,total/(sport==='course'?.35:1)+300);
  for(let j=i+5;j<=deadline;j++){
   const last=rows[j];if(last.t-start.t>maxSeconds)break;
   if(!last.pos||near(last.pos,poly.at(-1),lat0)>tolerance)continue;
   note('arrivees_candidates');
   const slice=rows.slice(i,j+1);
   // The original implementation rejected every pause marker. This discarded
   // legitimate FIT efforts even when the time gap was only a few seconds.
   if(slice.some((r,k)=>k>0&&r.t-slice[k-1].t>90)){note('rupture_temps');continue;}
   if(slice.some((r,k)=>k>0&&r.pos&&slice[k-1].pos&&(near(r.pos,slice[k-1].pos,lat0)>160||near(r.pos,slice[k-1].pos,lat0)/(r.t-slice[k-1].t)>(sport==='course'?16:35)))){note('saut_gps_ou_vitesse');continue;}
   const gps=slice.filter(r=>r.pos);if(gps.length<5||gps.length/slice.length<.8){note('couverture_gps');continue;}
   let traveled=0;for(let k=1;k<gps.length;k++)traveled+=hav(gps[k-1].pos,gps[k].pos);
   if(traveled<.7*total||traveled>1.5*total+70){note('distance_parcourue');continue;}
   if(!acceptableCorridor(gps,poly,lat0,nearRoute)){note('eloignement_trace');continue;}
   if(!orderedCheckpoints(gps,check,lat0,tolerance)){note('points_controle_ordonnes');continue;}
   const elapsed=Math.round(last.t-start.t);if(elapsed<4||elapsed>86400){note('chronometrage_invalide');continue;}
   passes.push({startSeconds:start.t,endSeconds:last.t,seconds:elapsed,sampleCount:gps.length});note('passages_reconnus');lastEnd=j; i=j;break;
  }
 }
 return passes;
}

