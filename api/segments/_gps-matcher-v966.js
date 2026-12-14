/* A LA DOPAMINE V9.66 - Deterministic server-only GPS matching.
 * Source: same full-route and ordered-checkpoint rules as verify.js V9.22.
 * No Strava GPS, no client-provided times, no fabricated passages.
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
export function matchSegment(segment,stream,{tolerance=25,nearRoute=35,maxPassages=20}={}){
 const poly=points(segment.points),total=poly.slice(1).reduce((sum,p,i)=>sum+hav(poly[i],p),0);
 const sport=segment.sport;if(!['course','velo'].includes(sport)||!Number.isFinite(total)||total<200||total>155000)throw new MatchError('invalid_segment');
 const rows=streamRows(stream),lat0=poly[0][0],check=checkpoints(poly,total);
 const bounds={south:Math.min(...poly.map(x=>x[0]))-.003,north:Math.max(...poly.map(x=>x[0]))+.003,west:Math.min(...poly.map(x=>x[1]))-.003,east:Math.max(...poly.map(x=>x[1]))+.003};
 if(!rows.some(r=>r.pos&&r.pos[0]>=bounds.south&&r.pos[0]<=bounds.north&&r.pos[1]>=bounds.west&&r.pos[1]<=bounds.east))return [];
 const passes=[];let lastEnd=-1;
 for(let i=0;i<rows.length-5&&passes.length<maxPassages;i++){
  const start=rows[i];if(i<=lastEnd||!start.pos||near(start.pos,poly[0],lat0)>tolerance)continue;
  if(i>0&&rows[i-1].pos&&near(rows[i-1].pos,poly[0],lat0)<=tolerance&&rows[i-1].t>=start.t-90)continue;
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
