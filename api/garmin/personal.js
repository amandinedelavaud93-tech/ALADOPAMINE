
/*
 * À LA DOPAMINE — Garmin Connect Personal API
 * Accès personnel, réservé à un seul utilisateur.
 * Clé Garmin conservée exclusivement côté Vercel.
 */
const BASE = 'https://personal.connectapi.garmin.com';
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MAX_RESULT_BYTES = 3_500_000;

let cache = { token: '', exp: 0 };

function reply(res, code, payload) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function fail(res, code, message) {
  reply(res, code, { ok: false, error: message });
}

function env(name) {
  return String(process.env[name] || '').trim();
}

function safeDate(value) {
  if (value == null || value === '') return '';
  const s = String(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) ||
      Number.isNaN(Date.parse(s + 'T12:00:00Z'))) return null;
  return s;
}

async function timed(url, options = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 9000);
  try {
    return await fetch(url, {
      ...options,
      signal: ctl.signal,
      redirect: 'error'
    });
  } finally {
    clearTimeout(timer);
  }
}

async function userFromSupabase(req) {
  const supabase = env('SUPABASE_URL').replace(/\/+$/, '');
  const anon = env('SUPABASE_ANON_KEY');

  if (!/^https:\/\/[^/]+\.supabase\.co$/.test(supabase) || !anon) {
    return {
      error: 'Supabase serveur non configuré : SUPABASE_URL et SUPABASE_ANON_KEY.'
    };
  }

  const header = String(req.headers.authorization || '');
  const match = header.match(/^Bearer\s+([^\s]+)$/i);

  if (!match) {
    return {
      error: 'Connecte-toi au site pour consulter Garmin.',
      code: 401
    };
  }

  const result = await timed(`${supabase}/auth/v1/user`, {
    headers: {
      apikey: anon,
      Authorization: `Bearer ${match[1]}`,
      Accept: 'application/json'
    }
  });

  if (!result.ok) {
    return {
      error: 'Session expirée : reconnecte-toi au site.',
      code: 401
    };
  }

  const user = await result.json();

  if (!UUID.test(String(user.id || ''))) {
    return { error: 'Compte non reconnu.', code: 403 };
  }

  return { id: String(user.id) };
}

async function garminToken(force = false) {
  if (!force && cache.token &&
      cache.exp > Date.now() + 120000) {
    return cache.token;
  }

  const key = env('GARMIN_PERSONAL_API_TOKEN');

  if (!key) {
    throw Object.assign(
      new Error('Clé Garmin absente dans les secrets Vercel.'),
      { status: 503 }
    );
  }

  const r = await timed(`${BASE}${TOKEN_PATH}`, {
    method: 'POST',
    headers: { Authorization: `ApiKey ${key}` }
  });

  if (!r.ok) {
    throw Object.assign(
      new Error(
        r.status === 401
          ? 'Clé Garmin expirée ou révoquée.'
          : 'Connexion Garmin indisponible.'
      ),
      { status: r.status === 401 ? 401 : 502 }
    );
  }

  const raw = (await r.text()).trim();
  let token = raw;

  if (raw.startsWith('{')) {
    const parsed = JSON.parse(raw);
    token = String(
      parsed.access_token || parsed.accessToken || ''
    );
  }

  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) {
    throw Object.assign(
      new Error('Format du jeton Garmin inattendu.'),
      { status: 502 }
    );
  }

  let exp = Date.now() + 23 * 3600000;

  try {
    const payload = JSON.parse(
      Buffer.from(token.split('.')[1], 'base64url')
        .toString('utf8')
    );

    if (Number.isFinite(payload.exp)) {
      exp = Math.min(exp, payload.exp * 1000);
    }
  } catch (_) {
    // Uniquement pour la durée du cache.
  }

  cache = { token, exp };
  return token;
}

async function garminGet(path, params) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await garminToken(attempt > 0);
    const url = new URL(path, BASE);

    for (const [k, v] of Object.entries(params || {})) {
      if (v !== undefined && v !== '') {
        url.searchParams.set(k, String(v));
      }
    }

    const r = await timed(url.toString(), {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: '*/*'
      }
    });

    if (r.status === 401 && attempt === 0) {
      cache = { token: '', exp: 0 };
      continue;
    }

    if (!r.ok) {
      throw Object.assign(
        new Error(
          r.status === 429
            ? 'Garmin limite temporairement les appels.'
            : `Garmin indisponible (HTTP ${r.status}).`
        ),
        { status: r.status === 429 ? 429 : 502 }
      );
    }

    return r;
  }

  throw Object.assign(
    new Error('Session Garmin expirée, vérifie la clé personnelle.'),
    { status: 401 }
  );
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'private, no-store, max-age=0');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Authorization');
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (req.method !== 'GET') {
    return fail(res, 405, 'Méthode non autorisée.');
  }

  const owner = env('GARMIN_PERSONAL_OWNER_UID');

  if (!UUID.test(owner)) {
    return fail(
      res, 503,
      'Définis GARMIN_PERSONAL_OWNER_UID dans Vercel avant le test.'
    );
  }

  try {
    const me = await userFromSupabase(req);

    if (me.error) {
      return fail(res, me.code || 503, me.error);
    }

    if (me.id !== owner) {
      return fail(
        res, 403,
        'Garmin personnel est réservé au compte de test autorisé.'
      );
    }

    const action = String(req.query?.action || 'status');

    if (action === 'status') {
      return reply(res, 200, {
        ok: true,
        personalOnly: true,
        configured: !!env('GARMIN_PERSONAL_API_TOKEN')
      });
    }

    if (action === 'list') {
      const start = Number(req.query?.start ?? 0);
      const limit = Number(req.query?.limit ?? 20);

      if (
        !Number.isSafeInteger(start) ||
        start < 0 ||
        start > 10000 ||
        !Number.isInteger(limit) ||
        limit < 1 ||
        limit > 25
      ) {
        return fail(res, 400, 'Pagination invalide.');
      }

      const startDate = safeDate(req.query?.startDate);
      const endDate = safeDate(req.query?.endDate);

      if (
        startDate === null ||
        endDate === null ||
        (startDate && endDate && startDate > endDate)
      ) {
        return fail(res, 400, 'Dates invalides.');
      }

      const r = await garminGet(
        '/activitylist-service/activities/search/activities',
        { start, limit, startDate, endDate }
      );

      const data = await r.json();

      const activities = Array.isArray(data)
        ? data
        : Array.isArray(data?.activities)
          ? data.activities
          : [];

      return reply(res, 200, {
        ok: true,
        activities: activities.slice(0, limit),
        start,
        limit,
        personalOnly: true
      });
    }

    if (action === 'detail' || action === 'download') {
      const id = String(req.query?.id || '');

      if (!/^\d{1,20}$/.test(id) || id === '0') {
        return fail(res, 400, 'Identifiant Garmin invalide.');
      }

      const path = action === 'detail'
        ? `/activity-service/activity/${id}`
        : `/download-service/files/activity/${id}`;

      const r = await garminGet(path);

      if (action === 'detail') {
        return reply(res, 200, {
          ok: true,
          personalOnly: true,
          activity: await r.json()
        });
      }

      const announced = Number(
        r.headers.get('content-length')
      );

      if (
        Number.isFinite(announced) &&
        announced > MAX_RESULT_BYTES
      ) {
        return fail(
          res, 413,
          'Fichier trop volumineux. Exporte-le directement depuis Garmin Connect.'
        );
      }

      const bytes = Buffer.from(await r.arrayBuffer());

      if (bytes.length > MAX_RESULT_BYTES) {
        return fail(
          res, 413,
          'Fichier trop volumineux : télécharge-le depuis Garmin Connect.'
        );
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="garmin-${id}.zip"`
      );
      res.end(bytes);
      return;
    }

    return fail(res, 400, 'Action inconnue.');
  } catch (error) {
    const code = [400, 401, 403, 413, 429, 503]
      .includes(error?.status)
      ? error.status
      : 502;

    return fail(
      res,
      code,
      error?.name === 'AbortError'
        ? 'Temps de réponse dépassé.'
        : (error?.message || 'Garmin indisponible.')
    );
  }
}

