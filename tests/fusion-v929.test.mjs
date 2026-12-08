// Exécuter : node --test tests/fusion-v929.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
const code = readFileSync(new URL('../src/dopamine-activity-fusion-v929.js', import.meta.url), 'utf8');
const sandbox = { window: {}, document: undefined };
runInNewContext(code, sandbox, { timeout: 5000 });
const engine = sandbox.window.DopamineUnifiedSourcesV929;
function garmin(id,date,time,sport,km,duration){
  return { id,user_id:'athlete-A',date,startTime:time,sport,source:'direct_import',importFormat:'fit',distanceKm:km,
    durationSeconds:duration,deviceAttribution:{manufacturer:'Garmin'},
    provenance:{kind:'original_device_file',originalDeviceFile:true} };
}
function strava(id,date,time,sport,km,duration){
  return { id:'strava_'+id,user_id:'athlete-A',date,startTime:time,sport,source:'strava',
    stravaActivityId:id,distanceKm:km,durationSeconds:duration };
}
const specs=[
  ['2026-12-08','12:46:20','course',8.013,2670],
  ['2026-12-08','13:28:36','marche',.116,70],
  ['2026-12-07','17:05:45','course',8.652,3033],
  ['2026-12-06','17:46:23','course',10.069,3570],
  ['2026-12-06','18:42:14','marche',.806,526],
  ['2026-12-05','13:22:20','course',10.01,3275],
  ['2026-12-05','14:17:16','marche',.754,499],
  ['2026-12-04','16:55:25','course',5.007,1372],
  ['2026-12-04','17:19:47','marche',.408,230]
];
const rows=specs.flatMap(([d,t,s,km,sec],i)=>[
  garmin(i+100,d,t,s,km,sec),
  strava(i+991,d,t,s,Number(km.toFixed(2)),Math.round(sec*.92))
]);
test('neuf paires sont consolidées sans suppression des originaux',()=>{
  const result=engine.analyze(rows);
  assert.equal(result.links.length,9);
  assert.equal(result.rows.length,9);
  assert.ok(result.rows.every(x=>x.source==='direct_import'));
  assert.equal(rows.length,18);
});
test('refuse les rapprochements incertains, autres comptes, virtualité divergente',()=>{
  assert.equal(engine.analyze([rows[0],{...rows[1],user_id:'athlete-B'}]).links.length,0);
  assert.equal(engine.analyze([rows[0],rows[1],{...rows[1],id:'strava_4567'}]).links.length,0);
  assert.equal(engine.analyze([{...rows[0],isIndoor:true},rows[1]]).links.length,0);
});
test('aucune donnée Strava API dans le Coach IA ou les segments GPS',()=>{
  assert.equal(engine.coachEligible(rows[1]),false);
  assert.equal(engine.segmentEligible(rows[1]),false);
  assert.equal(engine.coachEligible(rows[0]),true);
  assert.equal(engine.segmentEligible(rows[0]),true);
  assert.equal(engine.segmentEligible(rows[2]),false); // marche
});
test('le Fil regroupe les publications sans effacer likes ni commentaires',()=>{
  const posts=[
    {id:101,user_id:'athlete-A',session_id:100,audience:'community',
     likes:[{user_id:'u1',post_id:101}],comments:[{id:1,content:'Bravo',created_at:'2026-12-08T10:00:00Z'}]},
    {id:102,user_id:'athlete-A',session_id:-991,audience:'community',
     likes:[{user_id:'u1',post_id:102},{user_id:'u2',post_id:102}],
     comments:[{id:2,content:'Belle sortie',created_at:'2026-12-08T11:00:00Z'}]}
  ];
  const own=engine.groupFeedPosts(posts,rows,'athlete-A');
  assert.equal(own.length,1);
  assert.equal(own[0].likes.length,2);
  assert.equal(own[0].comments.length,2);
  assert.equal(own[0]._linkedPostIds.length,2);
  // Ne jamais inférer les liens d'un autre sportif depuis ses données privées.
  assert.equal(engine.groupFeedPosts(posts,rows,'athlete-B').length,2);
});
