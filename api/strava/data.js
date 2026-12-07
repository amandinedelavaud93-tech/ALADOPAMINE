
'use strict';

import B from '../../lib/strava-backend.cjs';

export default async function handler(req, res) {
  return B.withRoute(req, res, 'POST', async cfg => {
    const uid = await B.authenticatedUser(req, cfg);
    const input = B.body(req);
    const route = B.allowedResource(input.resource);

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

    if (
      route.kind === 'streams' ||
      route.kind === 'zones'
    ) {
      const detail = await B.stravaGet(
        'https://www.strava.com/api/v3/activities/' +
          route.id,
        pair.access
      );

      B.checkAthlete(
        detail,
        'detail',
        connection.athlete_id
      );
    }

    return B.json(res, 200, data, {
      'X-Dopamine-Strava-Athlete': connection.athlete_id,
      'X-Dopamine-Strava-Connection':
        connection.connection_id
    });
  });
}
