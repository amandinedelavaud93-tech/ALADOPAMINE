-- A LA DOPAMINE - V9.29 - Marquer comme lue SA notification de moderation.
-- A executer manuellement dans Supabase SQL Editor AVANT d'activer le bouton cote site.
-- Ne modifie ni les droits d'UPDATE sur la table ni les notifications existantes.
BEGIN;

CREATE OR REPLACE FUNCTION public.dcs_mark_staff_notice_read_v929(p_notice_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_updated boolean := false;
BEGIN
  IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL THEN
    RAISE EXCEPTION 'Authentification requise'
      USING ERRCODE='42501';
  END IF;
  IF p_notice_id IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.dopamine_staff_notifications
    SET read_at = COALESCE(read_at, now())
  WHERE id = p_notice_id
    AND recipient_id = v_actor
  RETURNING true INTO v_updated;

  RETURN COALESCE(v_updated,false);
END;
$function$;

REVOKE ALL ON FUNCTION public.dcs_mark_staff_notice_read_v929(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dcs_mark_staff_notice_read_v929(uuid)
  TO authenticated;

COMMIT;

-- Verification de lecture seule (lancer separement):
-- SELECT p.proname, p.prosecdef,
--        has_function_privilege('authenticated', p.oid,'EXECUTE') AS peut_marquer_lu
-- FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
-- WHERE n.nspname='public' AND p.proname='dcs_mark_staff_notice_read_v929';
