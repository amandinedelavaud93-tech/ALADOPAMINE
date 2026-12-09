-- A LA DOPAMINE V9.30 - rarity and weekly flash quests
-- Execute once in the Supabase SQL editor BEFORE deploying the index/asset.
-- Existing 600 trophy definitions, unlock rules and XP are not reset.

BEGIN;

CREATE TABLE IF NOT EXISTS public.dopamine_flash_quests_v930 (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  week_start date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('personal','common')),
  sport text NOT NULL,
  metric text NOT NULL CHECK (metric IN ('distance','minutes','sessions','multi')),
  target numeric(10,2) NOT NULL DEFAULT 0,
  reward_xp integer NOT NULL CHECK (reward_xp IN (15,25)),
  rerolls smallint NOT NULL DEFAULT 0 CHECK (rerolls BETWEEN 0 AND 1),
  awarded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,week_start,kind)
);
CREATE INDEX IF NOT EXISTS dopamine_flash_quests_v930_awards
  ON public.dopamine_flash_quests_v930(user_id) WHERE awarded_at IS NOT NULL;
ALTER TABLE public.dopamine_flash_quests_v930 ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dopamine_flash_quests_v930 FROM PUBLIC, anon, authenticated;
-- All writes/reads go through owner-scoped SECURITY DEFINER RPC below.

CREATE OR REPLACE FUNCTION public.dopamine_trophy_rarity_v930(p_catalog jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $rarity$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentification requise'; END IF;
  IF p_catalog IS NULL OR jsonb_typeof(p_catalog) <> 'array' OR jsonb_array_length(p_catalog) > 550
  THEN RAISE EXCEPTION 'Catalogue invalide'; END IF;
  RETURN COALESCE((
    WITH requested AS MATERIALIZED (
      SELECT DISTINCT r.trophy_id, r.sport
      FROM jsonb_to_recordset(p_catalog) AS r(trophy_id text,sport text)
      WHERE r.trophy_id ~ '^[A-Z]{3}-[0-9]{3}$'
        AND r.sport IN ('natation','velo','course','marche','hiit','autres','competition')
    ), verified AS MATERIALIZED (
      SELECT p.id AS user_id FROM public.profiles p
      WHERE public.dopamine_is_profile_verified_v97(p.id) IS TRUE
    ), active_sports AS MATERIALIZED (
      SELECT DISTINCT s.user_id,
        CASE
          WHEN lower(s.sport) IN ('natation','swim','openwaterswim') THEN 'natation'
          WHEN lower(s.sport) IN ('velo','vélo','ride','virtualride','bike') THEN 'velo'
          WHEN lower(s.sport) IN ('course','run','trailrun','trail','running') THEN 'course'
          WHEN lower(s.sport) IN ('marche','walk','hike') THEN 'marche'
          WHEN lower(s.sport) IN ('hiit','crossfit') THEN 'hiit'
          WHEN lower(s.sport) IN ('competition','triathlon','duathlon') THEN 'competition'
          ELSE 'autres' END AS sport
      FROM public.sessions s
      JOIN verified v ON v.user_id=s.user_id
    ), eligible AS (
      SELECT sport,COUNT(DISTINCT user_id)::integer AS members
      FROM active_sports GROUP BY sport
    ), holders AS (
      SELECT r.trophy_id,r.sport,COUNT(DISTINCT u.user_id)::integer AS members
      FROM requested r
      JOIN public.user_trophies u ON u.trophy_id=r.trophy_id
      JOIN active_sports a ON a.user_id=u.user_id AND a.sport=r.sport
      GROUP BY r.trophy_id,r.sport
    )
    SELECT jsonb_agg(jsonb_build_object(
      'trophyId',r.trophy_id,'sport',r.sport,
      'holders',COALESCE(h.members,0),'eligible',COALESCE(e.members,0)
    ) ORDER BY r.trophy_id)
    FROM requested r
    LEFT JOIN eligible e ON e.sport=r.sport
    LEFT JOIN holders h ON h.trophy_id=r.trophy_id AND h.sport=r.sport
  ),'[]'::jsonb);
END;
$rarity$;
REVOKE ALL ON FUNCTION public.dopamine_trophy_rarity_v930(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dopamine_trophy_rarity_v930(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.dopamine_flash_quest_v930(p_action text DEFAULT 'get')
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $flash$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  v_week date;
  v_idx integer;
  v_sports text[];
  v_sport text;
  v_metric text;
  v_target numeric;
  v_weekly_count numeric := 0;
  v_scale numeric := 1;
  v_personal public.dopamine_flash_quests_v930%ROWTYPE;
  v_common public.dopamine_flash_quests_v930%ROWTYPE;
  v_minutes numeric := 0;
  v_sessions integer := 0;
  v_dist_nat numeric := 0;
  v_dist_run numeric := 0;
  v_dist_bike numeric := 0;
  v_dist_walk numeric := 0;
  v_personal_progress numeric := 0;
  v_personal_percent numeric := 0;
  v_common_percent numeric := 0;
  v_common_minutes integer;
  v_common_sessions integer;
  v_common_factor numeric;
  v_common_distance_ratio numeric;
  v_xp_total integer := 0;
  v_personal_sport_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentification requise'; END IF;
  IF p_action NOT IN ('get','reroll') THEN RAISE EXCEPTION 'Action inconnue'; END IF;
  v_week := v_today - (EXTRACT(ISODOW FROM v_today)::integer - 1);
  v_idx := FLOOR(EXTRACT(EPOCH FROM v_week::timestamp) / 604800)::integer;

  SELECT COALESCE(ARRAY_AGG(z.sport ORDER BY z.cnt DESC,z.sport),ARRAY[]::text[])
    INTO v_sports
  FROM (
    SELECT CASE
      WHEN lower(s.sport) IN ('natation','swim','openwaterswim') THEN 'natation'
      WHEN lower(s.sport) IN ('velo','vélo','ride','virtualride','bike') THEN 'velo'
      WHEN lower(s.sport) IN ('course','run','trailrun','trail','running') THEN 'course'
      WHEN lower(s.sport) IN ('marche','walk','hike') THEN 'marche'
      WHEN lower(s.sport) IN ('hiit','crossfit') THEN 'hiit'
      WHEN lower(s.sport) IN ('competition','triathlon','duathlon') THEN 'competition'
      ELSE 'autres' END AS sport,
      COUNT(*) AS cnt
    FROM public.sessions s
    WHERE s.user_id=v_uid AND s.date::date >= v_week-42 AND s.date::date < v_week+7
    GROUP BY 1
  ) z WHERE z.sport <> 'competition';

  v_personal_sport_count := COALESCE(array_length(v_sports,1),0);
  IF v_personal_sport_count=0 THEN
    v_sport := 'all'; v_metric := 'sessions'; v_target := 1;
  ELSE
    v_sport := v_sports[1 + MOD(v_idx + get_byte(decode(md5(v_uid::text),'hex'),0),
                                        LEAST(3,v_personal_sport_count))];
    v_metric := CASE
      WHEN v_sport IN ('hiit','autres') THEN
        CASE WHEN MOD(v_idx,2)=0 THEN 'minutes' ELSE 'sessions' END
      ELSE (ARRAY['distance','minutes','sessions'])[1 + MOD(v_idx,3)]
    END;
  END IF;

  SELECT COUNT(*)::numeric/6 INTO v_weekly_count FROM public.sessions s
    WHERE s.user_id=v_uid AND s.date::date >= v_week-42 AND s.date::date < v_week
      AND (v_sport='all' OR
        CASE
          WHEN lower(s.sport) IN ('natation','swim','openwaterswim') THEN 'natation'
          WHEN lower(s.sport) IN ('velo','vélo','ride','virtualride','bike') THEN 'velo'
          WHEN lower(s.sport) IN ('course','run','trailrun','trail','running') THEN 'course'
          WHEN lower(s.sport) IN ('marche','walk','hike') THEN 'marche'
          WHEN lower(s.sport) IN ('hiit','crossfit') THEN 'hiit'
          ELSE 'autres' END=v_sport);
  v_scale := CASE WHEN v_weekly_count >= 5 THEN 1.4 WHEN v_weekly_count >= 3 THEN 1.2
                  WHEN v_weekly_count < 1 THEN 0.8 ELSE 1 END;

  IF v_personal_sport_count > 0 THEN
    v_target := CASE v_metric
      WHEN 'distance' THEN ROUND((CASE v_sport WHEN 'natation' THEN 0.6
        WHEN 'velo' THEN 18 WHEN 'course' THEN 6 WHEN 'marche' THEN 5 ELSE 3 END)*v_scale,2)
      WHEN 'minutes' THEN ROUND((CASE WHEN v_sport='hiit' THEN 25 ELSE 40 END)*v_scale)
      ELSE LEAST(3,GREATEST(1,ROUND(v_weekly_count * 0.9))) END;
  END IF;

  INSERT INTO public.dopamine_flash_quests_v930
    (user_id,week_start,kind,sport,metric,target,reward_xp)
  VALUES (v_uid,v_week,'personal',v_sport,v_metric,v_target,25)
  ON CONFLICT (user_id,week_start,kind) DO NOTHING;
  INSERT INTO public.dopamine_flash_quests_v930
    (user_id,week_start,kind,sport,metric,target,reward_xp)
  VALUES (v_uid,v_week,'common','all','multi',0,15)
  ON CONFLICT (user_id,week_start,kind) DO NOTHING;

  SELECT * INTO v_personal FROM public.dopamine_flash_quests_v930
    WHERE user_id=v_uid AND week_start=v_week AND kind='personal' FOR UPDATE;

  IF p_action='reroll' THEN
    IF v_personal.rerolls >= 1 THEN RAISE EXCEPTION 'Le changement de quête a déjà été utilisé cette semaine'; END IF;
    IF v_personal.awarded_at IS NOT NULL THEN RAISE EXCEPTION 'Cette quête est déjà réussie'; END IF;
    -- First try another practiced discipline, otherwise a different metric.
    IF v_personal_sport_count>1 THEN
      SELECT s INTO v_sport FROM unnest(v_sports) AS s
       WHERE s <> v_personal.sport ORDER BY s LIMIT 1;
    ELSE
      v_sport := v_personal.sport;
    END IF;
    v_metric := CASE WHEN v_personal.metric='distance' THEN 'minutes'
                     WHEN v_personal.metric='minutes' THEN 'sessions'
                     ELSE CASE WHEN v_sport IN ('hiit','autres','all') THEN 'minutes'
                               ELSE 'distance' END END;
    v_target := CASE v_metric
      WHEN 'distance' THEN ROUND((CASE v_sport WHEN 'natation' THEN 0.6
        WHEN 'velo' THEN 18 WHEN 'course' THEN 6 WHEN 'marche' THEN 5 ELSE 3 END)*v_scale,2)
      WHEN 'minutes' THEN ROUND((CASE WHEN v_sport='hiit' THEN 25 ELSE 40 END)*v_scale)
      ELSE LEAST(3,GREATEST(1,ROUND(v_weekly_count * 0.9))) END;
    UPDATE public.dopamine_flash_quests_v930 SET sport=v_sport,metric=v_metric,
      target=v_target,rerolls=1
      WHERE user_id=v_uid AND week_start=v_week AND kind='personal';
    SELECT * INTO v_personal FROM public.dopamine_flash_quests_v930
      WHERE user_id=v_uid AND week_start=v_week AND kind='personal';
  END IF;

  SELECT * INTO v_common FROM public.dopamine_flash_quests_v930
    WHERE user_id=v_uid AND week_start=v_week AND kind='common';
  v_common_minutes := 60 + (MOD(v_idx,3) * 15);
  v_common_sessions := 2 + MOD(v_idx,2);
  v_common_factor := 1 + (MOD(v_idx,3)*0.15);

  -- Use stable session data (not in-browser counters). Identify near-identical Garmin/Strava
  -- copies by sport+date+start minute+rounded metrics; never sum both for these quests.
  WITH source_rows AS (
    SELECT s.id,s.user_id,s.date::date AS day,
      CASE
        WHEN lower(s.sport) IN ('natation','swim','openwaterswim') THEN 'natation'
        WHEN lower(s.sport) IN ('velo','vélo','ride','virtualride','bike') THEN 'velo'
        WHEN lower(s.sport) IN ('course','run','trailrun','trail','running') THEN 'course'
        WHEN lower(s.sport) IN ('marche','walk','hike') THEN 'marche'
        WHEN lower(s.sport) IN ('hiit','crossfit') THEN 'hiit'
        WHEN lower(s.sport) IN ('competition','triathlon','duathlon') THEN 'competition'
        ELSE 'autres' END AS sport,
      GREATEST(0,CASE
        WHEN (s.session_payload->>'distanceKm') ~ '^[0-9]+([.,][0-9]+)?$'
        THEN REPLACE(s.session_payload->>'distanceKm',',','.')::numeric
        ELSE COALESCE(s.raw_val,0)::numeric END) AS km,
      GREATEST(0,CASE
        WHEN (s.session_payload->>'durationMinutes') ~ '^[0-9]+([.,][0-9]+)?$'
        THEN REPLACE(s.session_payload->>'durationMinutes',',','.')::numeric
        WHEN (s.session_payload->>'durationSeconds') ~ '^[0-9]+([.,][0-9]+)?$'
        THEN REPLACE(s.session_payload->>'durationSeconds',',','.')::numeric / 60
        ELSE COALESCE((SUBSTRING(s.duration::text FROM '([0-9]+)[[:space:]]*h'))::numeric,0)*60
           + COALESCE((SUBSTRING(s.duration::text FROM '([0-9]+)[[:space:]]*min'))::numeric,0)
        END) AS minutes,
      COALESCE(NULLIF(s.start_time::text,''),NULLIF(s.session_payload->>'startTime',''),'') AS start_clock,
      COALESCE(s.strava_activity_id::text,'') AS strava_id
    FROM public.sessions s
    WHERE s.user_id=v_uid AND s.date::date >= v_week AND s.date::date < v_week+7
  ), keyed AS (
    SELECT a.*,
      CASE WHEN a.start_clock <> '' THEN
        a.day::text || ':' || a.sport || ':' || LEFT(a.start_clock,5)
          || ':' || ROUND(a.minutes/5)::text || ':' || ROUND(a.km,0)::text
      WHEN a.strava_id <> '' THEN 'strava:' || a.strava_id
      ELSE 'session:' || a.id::text END AS source_key
    FROM source_rows a
  ), unique_activities AS (
    SELECT DISTINCT ON (source_key) * FROM keyed ORDER BY source_key,id
  )
  SELECT COALESCE(SUM(minutes),0),COUNT(*)::integer,
      COALESCE(SUM(km) FILTER (WHERE sport='natation'),0),
      COALESCE(SUM(km) FILTER (WHERE sport='course'),0),
      COALESCE(SUM(km) FILTER (WHERE sport='velo'),0),
      COALESCE(SUM(km) FILTER (WHERE sport='marche'),0),
      CASE v_personal.metric
        WHEN 'minutes' THEN COALESCE(SUM(minutes) FILTER (WHERE v_personal.sport='all' OR sport=v_personal.sport),0)
        WHEN 'distance' THEN COALESCE(SUM(km) FILTER (WHERE sport=v_personal.sport),0)
        ELSE COUNT(*) FILTER (WHERE v_personal.sport='all' OR sport=v_personal.sport)::numeric
      END
    INTO v_minutes,v_sessions,v_dist_nat,v_dist_run,v_dist_bike,v_dist_walk,v_personal_progress
  FROM unique_activities;

  v_personal_percent := LEAST(100,ROUND(100 * v_personal_progress / GREATEST(v_personal.target,0.01),1));
  v_common_distance_ratio := GREATEST(
    v_dist_nat/(0.75*v_common_factor),
    v_dist_run/(6*v_common_factor),
    v_dist_bike/(20*v_common_factor),
    v_dist_walk/(5*v_common_factor));
  v_common_percent := LEAST(100,ROUND(100 * GREATEST(
    v_minutes/v_common_minutes,
    v_sessions::numeric/v_common_sessions,
    v_common_distance_ratio),1));

  IF v_personal_percent >= 100 THEN
    UPDATE public.dopamine_flash_quests_v930 SET awarded_at=now()
      WHERE user_id=v_uid AND week_start=v_week AND kind='personal' AND awarded_at IS NULL;
  END IF;
  IF v_common_percent >= 100 THEN
    UPDATE public.dopamine_flash_quests_v930 SET awarded_at=now()
      WHERE user_id=v_uid AND week_start=v_week AND kind='common' AND awarded_at IS NULL;
  END IF;
  SELECT * INTO v_personal FROM public.dopamine_flash_quests_v930
    WHERE user_id=v_uid AND week_start=v_week AND kind='personal';
  SELECT * INTO v_common FROM public.dopamine_flash_quests_v930
    WHERE user_id=v_uid AND week_start=v_week AND kind='common';
  SELECT COALESCE(SUM(reward_xp),0)::integer INTO v_xp_total
    FROM public.dopamine_flash_quests_v930
    WHERE user_id=v_uid AND awarded_at IS NOT NULL;

  RETURN jsonb_build_object(
    'weekStart',v_week,'weekEnd',v_week+6,'xpTotal',v_xp_total,
    'personal',jsonb_build_object(
      'sport',v_personal.sport,'metric',v_personal.metric,'target',v_personal.target,
      'progress',v_personal_progress,'percent',v_personal_percent,
      'rerolls',v_personal.rerolls,'rewardXp',25,'awarded',v_personal.awarded_at IS NOT NULL),
    'common',jsonb_build_object(
      'minutes',ROUND(v_minutes,1),'sessions',v_sessions,
      'distNat',ROUND(v_dist_nat,2),'distRun',ROUND(v_dist_run,2),
      'distBike',ROUND(v_dist_bike,2),'distWalk',ROUND(v_dist_walk,2),
      'targetMinutes',v_common_minutes,'targetSessions',v_common_sessions,
      'distanceFactor',v_common_factor,'percent',v_common_percent,
      'rewardXp',15,'awarded',v_common.awarded_at IS NOT NULL)
  );
END;
$flash$;
REVOKE ALL ON FUNCTION public.dopamine_flash_quest_v930(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dopamine_flash_quest_v930(text) TO authenticated;

COMMIT;

-- Verification after execution:
-- SELECT proname FROM pg_proc WHERE proname IN
-- ('dopamine_trophy_rarity_v930','dopamine_flash_quest_v930');
-- SELECT COUNT(*) FROM public.dopamine_flash_quests_v930;
