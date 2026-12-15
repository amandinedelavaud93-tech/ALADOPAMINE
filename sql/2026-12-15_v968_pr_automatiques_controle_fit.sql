-- A LA DOPAMINE V9.68 / P0 -- A EXECUTER MANUELLEMENT DANS SUPABASE
-- Ne publie AUCUN chrono existant lors de l'installation.
-- Les publications automatiques requierent un accord EXPLICITE dans le profil.
-- Les passages prives et historiques restent prives sans cet accord.
BEGIN;

ALTER TABLE public.dopamine_segment_privacy
  ADD COLUMN IF NOT EXISTS auto_publish_verified_passages boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.dopamine_segment_privacy.auto_publish_verified_passages IS
  'Consentement explicite et revocable : rendre publics les passages GPS homologues actuels et futurs seulement avec profil public et show_in_rankings.';

CREATE OR REPLACE FUNCTION public.dcs_v968_auto_consent_effort()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.verified IS TRUE
     AND NEW.consent_public IS DISTINCT FROM TRUE
     AND EXISTS (
       SELECT 1 FROM public.dopamine_segment_privacy pref
       JOIN public.profiles profile ON profile.id = pref.user_id
       WHERE pref.user_id = NEW.athlete_id
         AND pref.auto_publish_verified_passages IS TRUE
         AND pref.show_in_rankings IS TRUE
         AND profile.visibility = 'public'
     ) THEN
    NEW.consent_public := TRUE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dcs_v968_auto_consent_effort ON public.dopamine_community_segment_efforts;
CREATE TRIGGER dcs_v968_auto_consent_effort
BEFORE INSERT OR UPDATE OF verified ON public.dopamine_community_segment_efforts
FOR EACH ROW EXECUTE FUNCTION public.dcs_v968_auto_consent_effort();

-- Le consentement a la publication des passages ANCIENS est egalement explicite :
-- cocher l'option V9.68 dans le profil declenche cet unique rattrapage.
CREATE OR REPLACE FUNCTION public.dcs_v968_backfill_on_optin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.auto_publish_verified_passages IS TRUE
    AND NEW.show_in_rankings IS TRUE
    AND EXISTS (
      SELECT 1 FROM public.profiles profile
      WHERE profile.id = NEW.user_id AND profile.visibility = 'public'
    ) THEN
      UPDATE public.dopamine_community_segment_efforts effort
         SET consent_public = TRUE
       WHERE effort.athlete_id = NEW.user_id
         AND effort.verified IS TRUE
         AND effort.consent_public IS DISTINCT FROM TRUE;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS dcs_v968_backfill_on_optin ON public.dopamine_segment_privacy;
CREATE TRIGGER dcs_v968_backfill_on_optin
AFTER UPDATE OF auto_publish_verified_passages, show_in_rankings
ON public.dopamine_segment_privacy
FOR EACH ROW
WHEN (NEW.auto_publish_verified_passages IS TRUE AND NEW.show_in_rankings IS TRUE)
EXECUTE FUNCTION public.dcs_v968_backfill_on_optin();

-- Revoquer l'option automatique retire les autorisations publiques accordees
-- a ses passages; leurs PR prives demeurent disponibles.
CREATE OR REPLACE FUNCTION public.dcs_v968_revoke_on_optout()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $
BEGIN
 IF OLD.auto_publish_verified_passages IS TRUE AND NEW.auto_publish_verified_passages IS FALSE THEN
   UPDATE public.dopamine_community_segment_efforts
      SET consent_public = FALSE
    WHERE athlete_id = NEW.user_id AND consent_public IS TRUE;
 END IF;
 RETURN NEW;
END;
$;

DROP TRIGGER IF EXISTS dcs_v968_revoke_on_optout ON public.dopamine_segment_privacy;
CREATE TRIGGER dcs_v968_revoke_on_optout
AFTER UPDATE OF auto_publish_verified_passages ON public.dopamine_segment_privacy
FOR EACH ROW EXECUTE FUNCTION public.dcs_v968_revoke_on_optout();

-- Controle d'integrite d'import. Resultat agrege uniquement,
-- jamais de coordonnees, FC ou details personnels renvoyes.
CREATE OR REPLACE FUNCTION public.dcs_my_fit_audit_v968(p_session_id bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  saved record;
  content jsonb;
  sample_count integer := 0;
  gps_count integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentification requise' USING ERRCODE = '42501';
  END IF;

  SELECT st.file_sha256, st.import_format, st.route_point_count,
         st.stream, sess.session_payload
    INTO saved
    FROM public.dopamine_activity_streams st
    JOIN public.sessions sess
      ON sess.id = st.session_id AND sess.user_id = st.user_id
   WHERE st.user_id = auth.uid() AND st.session_id = p_session_id
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok',false,'reason','no_saved_stream');
  END IF;

  IF saved.file_sha256 IS DISTINCT FROM (to_jsonb(saved.session_payload)->>'importFingerprint') THEN
    RETURN jsonb_build_object('ok',false,'reason','fingerprint_mismatch');
  END IF;

  content := to_jsonb(saved.stream);
  IF jsonb_typeof(content->'samples') = 'array' THEN
    sample_count := jsonb_array_length(content->'samples');
    SELECT count(*)::integer INTO gps_count
      FROM jsonb_array_elements(content->'samples') AS item(sample)
     WHERE jsonb_typeof(item.sample->2) = 'number'
       AND jsonb_typeof(item.sample->3) = 'number';
  END IF;

  RETURN jsonb_build_object(
    'ok', true,
    'session_id', p_session_id,
    'format', saved.import_format,
    'samples_saved', sample_count,
    'gps_samples_saved', gps_count,
    'route_points_saved', coalesce(saved.route_point_count,0),
    'fingerprint_verified', true
  );
END;
$$;
REVOKE ALL ON FUNCTION public.dcs_my_fit_audit_v968(bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dcs_my_fit_audit_v968(bigint) FROM anon;
GRANT EXECUTE ON FUNCTION public.dcs_my_fit_audit_v968(bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.dcs_v968_auto_consent_effort() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dcs_v968_backfill_on_optin() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dcs_v968_revoke_on_optout() FROM PUBLIC;

COMMIT;

-- Controle apres installation (aucune donne personnelle) :
-- SELECT column_name FROM information_schema.columns WHERE table_schema='public'
-- AND table_name='dopamine_segment_privacy' AND column_name='auto_publish_verified_passages';
