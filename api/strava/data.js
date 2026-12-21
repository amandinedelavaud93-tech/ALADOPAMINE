
'use strict';

import B from './_backend.cjs';

export default async function handler(req, res) {
  return B.withRoute(req, res, 'POST', async cfg => {
    const uid = await B.authenticatedUser(req, cfg);
    const input = B.body(req);
    const route = B.allowedResource(input.resource);

    if(route.kind!=='list'||input.view!=='private25') throw new B.AppError('resource_refused',400);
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
      connection.athlete_id
    );

    // Only the signed-in athlete's own list, with no route, biometric or social fields.
    const latest=await B.dbGet(cfg,uid);
    if(!latest)throw new B.AppError('reconnect_required',401);
    B.expectedMatch(latest,input);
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

