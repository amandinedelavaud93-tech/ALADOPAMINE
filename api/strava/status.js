
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({
      error: "method_not_allowed"
    });
  }

  const authorization = req.headers.authorization || "";

  if (!/^Bearer \S+$/.test(authorization)) {
    return res.status(401).json({
      error: "login_required"
    });
  }

  const supabaseUrl = (
    process.env.SUPABASE_URL || ""
  ).replace(/\/+$/, "");

  const publicKey =
    process.env.SUPABASE_ANON_KEY ||
    process.env.SUPABASE_PUBLISHABLE_KEY;

  const secretKey =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (
    !supabaseUrl ||
    !publicKey ||
    !secretKey ||
    !process.env.STRAVA_CLIENT_ID ||
    !process.env.STRAVA_CLIENT_SECRET
  ) {
    return res.status(503).json({
      error: "server_not_configured"
    });
  }

  try {
    // Verifier la session Supabase du sportif.
    const authResponse = await fetch(
      `${supabaseUrl}/auth/v1/user`,
      {
        headers: {
          apikey: publicKey,
          Authorization: authorization
        }
      }
    );

    if (!authResponse.ok) {
      return res.status(401).json({
        error: "login_required"
      });
    }

    const user = await authResponse.json();

    if (!user?.id) {
      return res.status(401).json({
        error: "login_required"
      });
    }

    // Lire uniquement la connexion du sportif.
    // Les identifiants Strava restent sur le serveur.
    const url = new URL(
      `${supabaseUrl}/rest/v1/strava_connections`
    );

    url.searchParams.set(
      "user_id",
      `eq.${user.id}`
    );
    url.searchParams.set(
      "select",
      "user_id,strava_athlete_id,refresh_token"
    );
    url.searchParams.set("limit", "1");

    const headers = {
      apikey: secretKey,
      Accept: "application/json"
    };

    // Compatibilite avec les anciennes cles JWT.
    if (secretKey.startsWith("eyJ")) {
      headers.Authorization = `Bearer ${secretKey}`;
    }

    const databaseResponse = await fetch(url, {
      headers,
      cache: "no-store"
    });

    if (!databaseResponse.ok) {
      console.error(
        "Strava status: Supabase HTTP",
        databaseResponse.status
      );

      return res.status(502).json({
        error: "storage_unavailable"
      });
    }

    const rows = await databaseResponse.json();
    const connection = Array.isArray(rows)
      ? rows[0]
      : null;

    const connected = Boolean(
      connection?.refresh_token &&
      /^[1-9]\d*$/.test(
        String(connection?.strava_athlete_id || "")
      )
    );

    return res.status(200).json({
      serverManaged: true,
      connected,
      ...(connected ? {
        athleteId: String(connection.strava_athlete_id),
        connectionId: String(user.id)
      } : {})
    });

  } catch (error) {
    console.error(
      "Strava status: server error",
      error?.message
    );

    return res.status(500).json({
      error: "service_unavailable"
    });
  }
}
