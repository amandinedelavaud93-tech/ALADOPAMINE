
'use strict';

import B from '../../lib/strava-backend.cjs';

export default async function handler(req, res) {
  return B.withRoute(req, res, 'GET', async cfg => {
    const uid = await B.authenticatedUser(req, cfg);
    const connection = await B.dbGet(cfg, uid);

    return B.json(res, 200, {
      serverManaged: true,
      connected: !!connection,
      ...(connection
        ? {
            athleteId: connection.athlete_id,
            connectionId: connection.connection_id
          }
        : {})
    });
  });
}
