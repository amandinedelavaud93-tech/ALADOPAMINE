
'use strict';

import crypto from 'node:crypto';
import B from '../../lib/strava-backend.cjs';

export default async function handler(req, res) {
  // Le retour Strava utilise un état sécurisé et un cookie HttpOnly.
  if (req.method !== 'GET') {
    return B.json(res, 405, { error: 'method_not_allowed' });
  }

  let cfg;

  try {
    cfg = B.config();
  } catch (e) {
    return B.respondError(res, e);
  }

  res.setHeader('Set-Cookie', B.cookieHeader('', 0));

  try {
    const sealed = B.oauthCookie(req);

    if (!sealed) {
      throw new B.AppError('oauth_state_invalid', 400);
    }

    let state;

    try {
      state = B.decodedState(cfg, sealed);
    } catch (_) {
      throw new B.AppError('oauth_state_invalid', 400);
    }

    const raw = req.query?.state;

    if (
      typeof raw !== 'string' ||
      raw.length !== state.nonce.length ||
      !crypto.timingSafeEqual(
        Buffer.from(raw),
        Buffer.from(state.nonce)
      )
    ) {
      throw new B.AppError('oauth_state_invalid', 400);
    }

    if (req.query?.error === 'access_denied') {
      throw new B.AppError('authorization_declined', 400);
    }

    const code = req.query?.code;

    if (
      typeof code !== 'string' ||
      !code ||
      code.length > 800
    ) {
      throw new B.AppError('oauth_state_invalid', 400);
    }

    const scopes = B.formatScopes(req.query?.scope);

    if (!/(?:^|[,\s])activity:read_all(?:$|[,\s])/.test(scopes)) {
      throw new B.AppError('scope_missing', 403);
    }

    const token = await B.exchange(cfg, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: cfg.origin + '/api/strava/callback'
    });

    if (!B.validAthlete(token)) {
      throw new B.AppError('reconnect_required', 401);
    }

    const previous = await B.dbGet(cfg, state.uid);

    const newRecord = {
      user_id: state.uid,
      connection_id: crypto.randomUUID(),
      athlete_id: String(token.athlete.id),
      scope: scopes,
      access_encrypted: B.seal(cfg, token.access_token),
      refresh_encrypted: B.seal(cfg, token.refresh_token),
      expires_at: token.expires_at,
      version: previous
        ? Number(previous.version) + 1
        : 1,
      updated_at: new Date().toISOString()
    };

    await B.dbPut(cfg, newRecord);

    return B.safeRedirect(res, cfg, 'connected');
  } catch (e) {
    const allowed = [
      'authorization_declined',
      'oauth_state_invalid',
      'reconnect_required',
      'scope_missing',
      'storage_unavailable',
      'connection_busy',
      'request_timeout'
    ];

    return B.safeRedirect(
      res,
      cfg,
      'failed',
      allowed.includes(e?.code)
        ? e.code
        : 'service_unavailable'
    );
  }
}
