-- A LA DOPAMINE V9.29 - Préférence Fil Dopamine (correctif RPC manquante)
-- A exécuter manuellement dans Supabase SQL Editor APRES vérification des tables.
-- Aucune suppression de séance ni de GPS. Aucune publication créée ici.
-- Cette fonction enregistre l'autorisation de publication automatique future.
-- Le déclencheur/worker de publication N'EST PAS ajouté par ce SQL :
-- ce choix seul n'active pas une publication automatisée.

BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.dopamine_feed_preferences') IS NULL THEN
    RAISE EXCEPTION 'Table dopamine_feed_preferences absente : ne pas installer la fonction avant le schéma Fil Dopamine.';
  END IF;
  IF to_regclass('public.feed_posts') IS NULL THEN
    RAISE EXCEPTION 'Table feed_posts absente : le Fil Dopamine doit être installé avant ce correctif.';
  END IF;
  IF to_regclass('public.profiles') IS NULL THEN
    RAISE EXCEPTION 'Table profiles absente.';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.dopamine_set_feed_auto_v924(p_enabled boolean)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_visibility text;
  v_verified boolean := false;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Connecte-toi pour modifier la préférence de partage.';
  END IF;
  IF p_enabled IS NULL THEN
    RAISE EXCEPTION 'Le choix de partage doit être Oui ou Non.';
  END IF;

  -- Un partage communautaire ne peut être demandé que par un profil public
  -- explicitement vérifié par Dopamine. Ne pas assouplir si la RPC manque.
  IF p_enabled THEN
    SELECT p.visibility INTO v_visibility
    FROM public.profiles p
    WHERE p.id = v_user_id;
    IF lower(coalesce(v_visibility,'')) <> 'public' THEN
      RAISE EXCEPTION 'Choisis un profil public avant de demander le partage automatique.';
    END IF;
    IF to_regprocedure('public.dopamine_is_profile_verified_v97(uuid)') IS NULL THEN
      RAISE EXCEPTION 'Vérification Dopamine indisponible : partage automatique refusé.';
    END IF;
    EXECUTE 'SELECT public.dopamine_is_profile_verified_v97($1)'
      INTO v_verified USING v_user_id;
    IF v_verified IS DISTINCT FROM true THEN
      RAISE EXCEPTION 'Ton profil doit être vérifié par Dopamine avant le partage automatique.';
    END IF;
  END IF;

  INSERT INTO public.dopamine_feed_preferences (user_id, auto_publish, enabled_at)
  VALUES (v_user_id, p_enabled, CASE WHEN p_enabled THEN now() ELSE NULL END)
  ON CONFLICT (user_id) DO UPDATE SET
    auto_publish = EXCLUDED.auto_publish,
    enabled_at = EXCLUDED.enabled_at;

  -- Désactiver masque les publications communautaires précédemment autorisées.
  -- Elles sont conservées en base, avec likes et commentaires; aucune republication
  -- automatique rétroactive n'est pratiquée lors d'une réactivation.
  IF NOT p_enabled THEN
    UPDATE public.feed_posts
    SET audience = 'private'
    WHERE user_id = v_user_id AND audience = 'community';
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.dopamine_set_feed_auto_v924(boolean)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dopamine_set_feed_auto_v924(boolean)
  TO authenticated;

COMMIT;
