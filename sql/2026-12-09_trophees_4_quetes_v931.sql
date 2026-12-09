-- A LA DOPAMINE - V9.31 Preview: 4 Quetes Flash par semaine (2 personnelles + 2 communes).
-- PREALABLE: executer d'abord sql/2026-12-09_trophees_quetes_rareté_v930.sql.
-- Migration non destructive : les quetes deja attribuees en v930 deviennent slot 1,
-- leur progres, leurs XP acquis et leurs dates d'attribution sont conserves.
-- NE PAS EXECUTER EN PRODUCTION AVANT TESTS RLS / AUTH / ANTI-DOUBLONS / SOURCES.
BEGIN;

ALTER TABLE public.dopamine_flash_quests_v930
  ADD COLUMN IF NOT EXISTS slot smallint NOT NULL DEFAULT 1 CHECK (slot BETWEEN 1 AND 2);

-- Ancienne cle (user_id,week_start,kind), etendue au slot sans effacer de lignes.
DO $pk$
BEGIN
 IF EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.dopamine_flash_quests_v930'::regclass
      AND contype='p'
      AND pg_get_constraintdef(oid) NOT LIKE '%slot%'
 ) THEN
   ALTER TABLE public.dopamine_flash_quests_v930 DROP CONSTRAINT dopamine_flash_quests_v930_pkey;
   ALTER TABLE public.dopamine_flash_quests_v930
     ADD CONSTRAINT dopamine_flash_quests_v930_pkey PRIMARY KEY (user_id,week_start,kind,slot);
 END IF;
END $pk$;

-- Remplace l'ancienne RPC une-quête-par-type sans changer le nom de la table.
DROP FUNCTION IF EXISTS public.dopamine_flash_quest_v930(text);

CREATE OR REPLACE FUNCTION public.dopamine_flash_quest_v930(
  p_action text DEFAULT 'get', p_slot integer DEFAULT 1
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $flash$
DECLARE
 v_uid uuid := auth.uid();
 v_today date := (now() AT TIME ZONE 'Europe/Paris')::date;
 v_week date;
 v_week_index integer;
 v_hash integer;
 v_sports text[];
 v_n integer;
 v_i integer;
 v_slot integer;
 v_kind text;
 v_sport text;
 v_metric text;
 v_target numeric;
 v_prior_weekly numeric;
 v_scale numeric;
 v_q public.dopamine_flash_quests_v930%ROWTYPE;
 v_progress numeric;
 v_percent numeric;
 v_awarded boolean;
 v_cards jsonb := '[]'::jsonb;
 v_xp_total integer := 0;
 v_xp_year integer := 0;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentification requise'; END IF;
 IF p_action NOT IN ('get','reroll') OR p_slot NOT BETWEEN 1 AND 2
 THEN RAISE EXCEPTION 'Parametres invalides'; END IF;

 v_week := v_today - (EXTRACT(ISODOW FROM v_today)::integer - 1);
 v_week_index := FLOOR(EXTRACT(EPOCH FROM v_week::timestamp)/604800)::integer;
 v_hash := get_byte(decode(md5(v_uid::text),'hex'),0);

 -- Le choix des disciplines personnelles tourne selon les semaines.
 -- Ne jamais effacer les anciens objectifs s'ils existent deja.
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
      ELSE 'autres' END AS sport, COUNT(*) AS cnt
   FROM public.sessions s
   WHERE s.user_id=v_uid AND s.date::date >= v_week-42 AND s.date::date < v_week
   GROUP BY 1
 ) z WHERE z.sport <> 'competition';
 v_n := COALESCE(array_length(v_sports,1),0);

 FOR v_i IN 1..4 LOOP
   v_kind := CASE WHEN v_i<=2 THEN 'personal' ELSE 'common' END;
   v_slot := CASE WHEN v_i<=2 THEN v_i ELSE v_i-2 END;
   IF v_kind='common' THEN
      v_sport := 'all';
      v_metric := CASE WHEN v_slot=1 THEN 'minutes' ELSE 'sessions' END;
      v_target := CASE WHEN v_slot=1 THEN 60+15*MOD(v_week_index,3)
                       ELSE 2+MOD(v_week_index,2) END;
   ELSE
      v_sport := CASE WHEN v_n>0 THEN v_sports[1+MOD(v_week_index+v_hash+v_slot-1,v_n)] ELSE 'all' END;
      v_metric := CASE
         WHEN v_slot=1 AND v_sport IN ('hiit','autres','all') THEN 'minutes'
         WHEN v_slot=1 AND MOD(v_week_index,2)=0 THEN 'distance'
         WHEN v_slot=1 THEN 'minutes'
         WHEN MOD(v_week_index,2)=0 THEN 'sessions'
         ELSE 'minutes' END;
      SELECT COUNT(*)::numeric/6 INTO v_prior_weekly FROM public.sessions s
       WHERE s.user_id=v_uid AND s.date::date >= v_week-42 AND s.date::date < v_week
         AND (v_sport='all' OR
           CASE
             WHEN lower(s.sport) IN ('natation','swim','openwaterswim') THEN 'natation'
             WHEN lower(s.sport) IN ('velo','vélo','ride','virtualride','bike') THEN 'velo'
             WHEN lower(s.sport) IN ('course','run','trailrun','trail','running') THEN 'course'
             WHEN lower(s.sport) IN ('marche','walk','hike') THEN 'marche'
             WHEN lower(s.sport) IN ('hiit','crossfit') THEN 'hiit'
             ELSE 'autres' END = v_sport);
      v_scale := CASE WHEN v_prior_weekly >= 5 THEN 1.5
                      WHEN v_prior_weekly >= 3 THEN 1.25
                      WHEN v_prior_weekly < 1 THEN 0.8 ELSE 1 END;
      v_target := CASE v_metric
         WHEN 'distance' THEN ROUND((CASE v_sport
           WHEN 'natation' THEN 0.7 WHEN 'velo' THEN 20
           WHEN 'course' THEN 6 WHEN 'marche' THEN 4 ELSE 3 END)*v_scale,2)
         WHEN 'minutes' THEN ROUND((CASE
           WHEN v_sport='hiit' THEN 25 WHEN v_sport='all' THEN 30
           ELSE 40 END)*v_scale)
         ELSE LEAST(4,GREATEST(1,CEIL(v_prior_weekly))) END;
   END IF;
   INSERT INTO public.dopamine_flash_quests_v930
     (user_id,week_start,kind,slot,sport,metric,target,reward_xp)
   VALUES (v_uid,v_week,v_kind,v_slot,v_sport,v_metric,v_target,
           CASE WHEN v_kind='personal' THEN 25 ELSE 15 END)
   ON CONFLICT (user_id,week_start,kind,slot) DO NOTHING;
 END LOOP;

 IF p_action='reroll' THEN
   SELECT * INTO v_q FROM public.dopamine_flash_quests_v930
   WHERE user_id=v_uid AND week_start=v_week AND kind='personal' AND slot=p_slot FOR UPDATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Quete personnelle introuvable'; END IF;
   IF v_q.rerolls>=1 THEN RAISE EXCEPTION 'Changement deja utilise pour cette quete'; END IF;
   IF v_q.awarded_at IS NOT NULL THEN RAISE EXCEPTION 'Quete deja reussie'; END IF;
   -- Sport alternatif si possible, sinon autre mesure (limite les repetitions).
   v_sport := CASE WHEN v_n>1
     THEN v_sports[1+MOD(v_week_index+v_hash+p_slot,v_n)]
     ELSE v_q.sport END;
   v_metric := CASE
     WHEN v_q.metric='distance' THEN 'minutes'
     WHEN v_q.metric='minutes' THEN 'sessions'
     WHEN v_sport IN ('all','hiit','autres') THEN 'minutes'
     ELSE 'distance' END;
   SELECT COUNT(*)::numeric/6 INTO v_prior_weekly FROM public.sessions s
     WHERE s.user_id=v_uid AND s.date::date >= v_week-42 AND s.date::date < v_week
       AND (v_sport='all' OR
          CASE
            WHEN lower(s.sport) IN ('natation','swim','openwaterswim') THEN 'natation'
            WHEN lower(s.sport) IN ('velo','vélo','ride','virtualride','bike') THEN 'velo'
            WHEN lower(s.sport) IN ('course','run','trailrun','trail','running') THEN 'course'
            WHEN lower(s.sport) IN ('marche','walk','hike') THEN 'marche'
            WHEN lower(s.sport) IN ('hiit','crossfit') THEN 'hiit'
            ELSE 'autres' END = v_sport);
   v_scale := CASE WHEN v_prior_weekly>=5 THEN 1.5 WHEN v_prior_weekly>=3 THEN 1.25
                   WHEN v_prior_weekly<1 THEN 0.8 ELSE 1 END;
   v_target := CASE v_metric
      WHEN 'distance' THEN ROUND((CASE v_sport
        WHEN 'natation' THEN 0.7 WHEN 'velo' THEN 20
        WHEN 'course' THEN 6 WHEN 'marche' THEN 4 ELSE 3 END)*v_scale,2)
      WHEN 'minutes' THEN ROUND((CASE WHEN v_sport='hiit' THEN 25
        WHEN v_sport='all' THEN 30 ELSE 40 END)*v_scale)
      ELSE LEAST(4,GREATEST(1,CEIL(v_prior_weekly))) END;
   UPDATE public.dopamine_flash_quests_v930 SET
      sport=v_sport,metric=v_metric,target=v_target,rerolls=rerolls+1
   WHERE user_id=v_uid AND week_start=v_week AND kind='personal' AND slot=p_slot;
 END IF;

 -- Toutes les quetes partent des activites autorisees et stockees cote serveur,
 -- pas de valeur presentee par le navigateur. Les activites jumelles sont
 -- rapprochees par jour/sport/heure/duree/distance lorsque possible.
 FOR v_q IN
   SELECT * FROM public.dopamine_flash_quests_v930
   WHERE user_id=v_uid AND week_start=v_week
   ORDER BY CASE WHEN kind='personal' THEN 0 ELSE 1 END,slot
 LOOP
   WITH source_rows AS (
     SELECT s.id,s.date::date AS day,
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
         THEN REPLACE(s.session_payload->>'durationSeconds',',','.')::numeric/60
         ELSE COALESCE((SUBSTRING(s.duration::text FROM '([0-9]+)[[:space:]]*h'))::numeric,0)*60
             +COALESCE((SUBSTRING(s.duration::text FROM '([0-9]+)[[:space:]]*min'))::numeric,0)
         END) AS minutes,
       COALESCE(NULLIF(s.start_time::text,''),NULLIF(s.session_payload->>'startTime',''),'') AS start_clock,
       COALESCE(s.strava_activity_id::text,'') AS strava_id
     FROM public.sessions s
     WHERE s.user_id=v_uid AND s.date::date >= v_week AND s.date::date < v_week+7
   ), keyed AS (
     SELECT a.*,CASE
       WHEN a.start_clock<>'' THEN a.day::text||':'||a.sport||':'||
         LEFT(a.start_clock,5)||':'||ROUND(a.minutes/5)::text||':'||ROUND(a.km,0)::text
       WHEN a.strava_id<>'' THEN 'strava:'||a.strava_id
       ELSE 'session:'||a.id::text END AS source_key
     FROM source_rows a
   ), unique_sessions AS (
     SELECT DISTINCT ON (source_key) * FROM keyed ORDER BY source_key,id
   )
   SELECT CASE v_q.metric
     WHEN 'distance' THEN COALESCE(SUM(km) FILTER (WHERE sport=v_q.sport),0)
     WHEN 'minutes' THEN COALESCE(SUM(minutes) FILTER (WHERE v_q.sport='all' OR sport=v_q.sport),0)
     ELSE (COUNT(*) FILTER (WHERE v_q.sport='all' OR sport=v_q.sport))::numeric END
     INTO v_progress
   FROM unique_sessions;

   v_progress := COALESCE(v_progress,0);
   v_percent := LEAST(100,ROUND(100*v_progress/GREATEST(v_q.target,0.01),1));
   IF v_percent>=100 THEN
      UPDATE public.dopamine_flash_quests_v930 SET awarded_at=now()
      WHERE user_id=v_uid AND week_start=v_week
        AND kind=v_q.kind AND slot=v_q.slot AND awarded_at IS NULL;
   END IF;
   SELECT awarded_at IS NOT NULL INTO v_awarded FROM public.dopamine_flash_quests_v930
    WHERE user_id=v_uid AND week_start=v_week AND kind=v_q.kind AND slot=v_q.slot;

   v_cards := v_cards||jsonb_build_array(jsonb_build_object(
      'id',v_q.kind||'-'||v_q.slot,'kind',v_q.kind,'slot',v_q.slot,
      'sport',v_q.sport,'metric',v_q.metric,
      'target',v_q.target,'progress',v_progress,'percent',v_percent,
      'rerolls',v_q.rerolls,'rewardXp',v_q.reward_xp,'awarded',v_awarded
   ));
 END LOOP;

 SELECT COALESCE(SUM(reward_xp),0)::integer,
        COALESCE(SUM(reward_xp) FILTER (WHERE week_start>=DATE_TRUNC('year',v_week::timestamp)::date
                                     AND week_start<DATE_TRUNC('year',v_week::timestamp)::date+INTERVAL '1 year'),0)::integer
 INTO v_xp_total,v_xp_year
 FROM public.dopamine_flash_quests_v930
 WHERE user_id=v_uid AND awarded_at IS NOT NULL;

 RETURN jsonb_build_object(
   'weekStart',v_week,'weekEnd',v_week+6,
   'xpTotal',v_xp_total,'xpYear',v_xp_year,'quests',v_cards
 );
END;
$flash$;

REVOKE ALL ON FUNCTION public.dopamine_flash_quest_v930(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dopamine_flash_quest_v930(text,integer) TO authenticated;
COMMIT;

-- Verification apres migration :
-- SELECT column_name FROM information_schema.columns
-- WHERE table_name='dopamine_flash_quests_v930' AND column_name='slot';
-- SELECT proname,pg_get_function_identity_arguments(oid)
-- FROM pg_proc WHERE proname='dopamine_flash_quest_v930';
-- SELECT count(*) FROM public.dopamine_flash_quests_v930;
