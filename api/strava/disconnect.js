
'use strict';

import B from '../../lib/strava-backend.cjs';

export default async function handler(req, res) {
  return B.withRoute(req, res, 'POST', async cfg => {
    const uid = await B.authenticatedUser(req, cfg);
    const input = B.body(req);

    if (input.confirm !== true) {
      throw new B.AppError('request_invalid');
    }

    const row = await B.dbGet(cfg, uid);

    if (!row) {
      throw new B.AppError('reconnect_required', 401);
    }

    B.expectedMatch(row, input);

    const basic = Buffer.from(
      cfg.clientId + ':' + cfg.clientSecret
    ).toString('base64');

    const token = B.unseal(cfg, row.refresh_encrypted);

    const response = await B.timed(
      'https://www.strava.com/oauth/revoke',
      {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + basic,
          'Content-Type': 'application/x-www-form-urlencoded'
        },
        body: new URLSearchParams({
          token,
          token_type_hint: 'refresh_token'
        }).toString()
      }
    );

    if (!response.ok) {
      throw new B.AppError('revocation_failed', 502);
    }

    const removed = await B.dbDelete(
      cfg,
      uid,
      row.connection_id
    );

    if (!removed) {
      throw new B.AppError('storage_unavailable', 503);
    }

    return B.json(res, 200, {
      credentialsRemoved: true,
      revocationConfirmed: true
    });
  });
}
