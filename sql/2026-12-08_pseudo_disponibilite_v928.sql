-- A LA DOPAMINE : disponibilite et unicite des pseudos (V9.28)
-- Execution unique dans Supabase > SQL Editor, role postgres.
-- Pas de suppression de compte, profil, activite ou session.

-- Arret volontaire si des pseudos ne different que par la casse / les espaces.
-- En cas d'erreur, controler sans supprimer :
-- SELECT lower(btrim(username)) AS pseudo, count(*) AS total,
--        array_agg(left(id::text,8)) AS comptes
-- FROM public.profiles
-- WHERE nullif(btrim(username),'') IS NOT NULL
-- GROUP BY lower(btrim(username))
-- HAVING count(*) > 1;
DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE nullif(btrim(username), '') IS NOT NULL
    GROUP BY lower(btrim(username))
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Des pseudos sont en conflit apres normalisation (casse/espaces). Verifier la requete du commentaire avant de relancer.';
  END IF;
END;
$$;

-- Le pseudo sportif est facultatif dans le formulaire.
-- NULL n'est pas reserve et n'entre pas en conflit avec d'autres profils.
ALTER TABLE public.profiles ALTER COLUMN username DROP NOT NULL;

-- L'ancienne contrainte profiles_username_key peut rester en place.
-- Nouvel index: Escarm, ESCARM et " escarm " se valent.
CREATE UNIQUE INDEX IF NOT EXISTS dopamine_profiles_username_ci_uq
ON public.profiles ((lower(btrim(username))))
WHERE username IS NOT NULL AND btrim(username) <> '';

-- Verification pour inscription (anon) et modification du profil (authenticated).
-- SECURITY DEFINER limite la reponse a un booleen; aucune donnee privee renvoyee.
CREATE OR REPLACE FUNCTION public.dopamine_username_available(p_username text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT CASE
    WHEN p_username IS NULL OR char_length(btrim(p_username)) NOT BETWEEN 3 AND 24
      THEN false
    ELSE NOT EXISTS (
      SELECT 1
      FROM public.profiles AS p
      WHERE lower(btrim(p.username)) = lower(btrim(p_username))
        AND (auth.uid() IS NULL OR p.id <> auth.uid())
    )
  END;
$function$;

REVOKE ALL ON FUNCTION public.dopamine_username_available(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dopamine_username_available(text) TO anon, authenticated;

-- Verification sans effet de bord (false = indisponible / format invalide).
SELECT public.dopamine_username_available('Escarm') AS escarm_disponible;
