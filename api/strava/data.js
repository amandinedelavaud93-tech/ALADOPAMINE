
'use strict';

import B from './_backend.cjs';

export default async function handler(req, res) {
  return B.withRoute(req, res, 'POST', async cfg => {
    const uid = await B.authenticatedUser(req, cfg);
    const input = B.body(req);
    const route = B.allowedResource(input.resource);

    if(!(route.kind==='list'&&input.view==='private25'||route.kind==='detail'&&input.view==='fiche64')) throw new B.AppError('resource_refused',400);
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
      detail.estimated64=data.device_watts!==true;
      const line=data.map?.summary_polyline||data.map?.polyline;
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


