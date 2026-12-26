
'use strict';

import B from './_backend.cjs';

export default async function handler(req, res) {
  return B.withRoute(req, res, 'POST', async cfg => {
    const uid = await B.authenticatedUser(req, cfg);
    const input = B.body(req);
    const route = B.allowedResource(input.resource);

    if(!(route.kind==='list'&&input.view==='private25'||route.kind==='detail'&&['fiche64','zones65'].includes(input.view))) throw new B.AppError('resource_refused',400);
    let connection = await B.dbGet(cfg, uid);

    if (!connection) {
      throw new B.AppError('reconnect_required', 401);
    }

    B.expectedMatch(connection, input);
    B.ensureTokenCapabilities(connection);

    let pair = await B.getValidAccess(cfg, connection);
    connection = pair.row;

    let data;

    try {
      data = await B.stravaGet(route.url, pair.access);
    } catch (e) {
      if (e.code !== 'reconnect_required') throw e;

      const refreshed = await B.dbGet(cfg, uid);

      if (
        refreshed &&
        Number(refreshed.version) > Number(connection.version)
      ) {
        connection = refreshed;
        pair = await B.getValidAccess(cfg, connection);
        data = await B.stravaGet(route.url, pair.access);
      } else {
        throw e;
      }
    }

    B.checkAthlete(
      data,
      route.kind,
      String(connection.athlete_id)
    );

    // Verify the connection again after the upstream fetch. Only a single private view may request detail.
    const latest=await B.dbGet(cfg,uid);
    if(!latest)throw new B.AppError('reconnect_required',401);
    B.expectedMatch(latest,input);
    if(route.kind==='detail'){
      const id=String(data.id_str??data.id);
      if(!/^[1-9]\d{0,19}$/.test(id)||route.url.pathname!=='/api/v3/activities/'+id||
        typeof data.id==='number'&&!Number.isSafeInteger(data.id)&&!data.id_str)throw new B.AppError('resource_refused',400);
      const detail={id,athlete:{id_str:String(latest.athlete_id)},name:String(data.name||'').slice(0,320),description:String(data.description||'').slice(0,5000)};
      for(const k of ['moving_time','elapsed_time','distance','average_heartrate','max_heartrate','total_elevation_gain','average_cadence','average_watts','max_speed','kilojoules','calories']){
        if(Number.isFinite(data[k])&&data[k]>=0)detail[k]=data[k]
      }
      if(input.view==='zones65'){
        let zones=[];
        try{
          const answer=await B.stravaGet(new URL(route.url.origin+route.url.pathname+'/zones'),pair.access);
          if(Array.isArray(answer))zones=answer.filter(z=>['heartrate','power','speed','pace'].includes(z?.type)&&Array.isArray(z.distribution_buckets)).slice(0,6).map(z=>({type:z.type,buckets:z.distribution_buckets.filter(b=>Number.isFinite(b?.time)&&b.time>=0&&Number.isFinite(b.min)&&Number.isFinite(b.max)).slice(0,50).map(({min,max,time})=>({min,max,time}))}));
        }catch(e){if(!['scope_missing','resource_refused'].includes(e.code))throw e}
        const current=await B.dbGet(cfg,uid);
        if(!current)throw new B.AppError('reconnect_required',401);
        B.expectedMatch(current,input);
        return B.json(res,200,{id,athlete:detail.athlete,zones},{'Cache-Control':'private, no-store','X-Dopamine-Strava-Athlete':latest.athlete_id,'X-Dopamine-Strava-Connection':latest.connection_id})
      }
      for(const field of ['sport_type','device_name'])if(typeof data[field]==='string')detail[field]=data[field].slice(0,100);
      detail.trainer=data.trainer===true;
      for(const field of ['average_temp','max_watts','weighted_average_watts'])if(Number.isFinite(data[field]))detail[field]=data[field];
      for(const key of ['splits_metric','laps','best_efforts']){
        if(!Array.isArray(data[key]))continue;
        detail[key]=data[key].filter(x=>x&&Number.isFinite(x.distance)&&x.distance>=0).slice(0,1500).map(x=>{
          const row={};
          if(typeof x.name==='string')row.name=x.name.slice(0,120);
          for(const k of ['distance','moving_time','elapsed_time','average_speed','elevation_difference','total_elevation_gain','average_heartrate','average_cadence','average_watts'])if(Number.isFinite(x[k]))row[k]=x[k];
          return row
        })
      }
      detail.estimated64=data.device_watts!==true;
      const line=data.map?.polyline||data.map?.summary_polyline;
      if(typeof line==='string'&&line.length<=180000&&/^[?-~]+$/.test(line))detail.map={summary_polyline:line};
      for(const raw of Object.values(data.photos?.primary?.urls||{}).reverse()){
        try{const u=new URL(raw);if(u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&(/(^|\.)strava(usercontent)?\.(com|net)$/.test(u.hostname)||u.hostname==='dgtzuqphqg23d.cloudfront.net')){detail.photo64=u.href;break}}catch{}
      }
      return B.json(res,200,detail,{'Cache-Control':'private, no-store','X-Dopamine-Strava-Athlete':latest.athlete_id,'X-Dopamine-Strava-Connection':latest.connection_id})
    }
    const rows=data.map(a=>({
      athlete:{id_str:String(latest.athlete_id)},id:String(a.id_str??a.id),
      name:String(a.name??'').slice(0,160),sport_type:a.sport_type||a.type,
      start_date_local:a.start_date_local,distance:a.distance,moving_time:a.moving_time,
      device_name:a.device_name||null
    }));
    return B.json(res, 200, rows, {
      'Cache-Control':'private, no-store',
      'X-Dopamine-Strava-Athlete': connection.athlete_id,
      'X-Dopamine-Strava-Connection':
        connection.connection_id
    });
  });
}


