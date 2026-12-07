
'use strict';

import crypto from 'node:crypto';
import B from '../../lib/strava-backend.cjs';

export default async function handler(req, res) {
  return B.withRoute(req, res, 'POST', async cfg => {
    const uid = await B.authenticatedUser(req, cfg);

    B.body(req);

    const nonce = crypto.randomBytes(24)
      .toString('base64url');

    const exp = Date.now() + 10 * 60 * 1000;

    res.setHeader(
      'Set-Cookie',
      B.cookieHeader(
        B.encodedState(cfg, { uid, nonce, exp })
      )
    );

    const url = new URL(
      'https://www.strava.com/oauth/authorize'
    );

    url.searchParams.set('client_id', cfg.clientId);
    url.searchParams.set('response_type', 'code');

    url.searchParams.set(
      'redirect_uri',
      cfg.origin + '/api/strava/callback'
    );

    url.searchParams.set('approval_prompt', 'auto');
    url.searchParams.set('scope', 'read,activity:read_all');
    url.searchParams.set('state', nonce);

    return B.json(res, 200, {
      authorizationUrl: url.href
    });
  });
}
