-- A LA DOPAMINE V9.31 | Groupes communautaires, preparation locale du 09/12/2026.
-- NE PAS EXECUTER EN PRODUCTION AVANT AUDIT DE SCHEMA, RLS ET TESTS DE ROLES.
-- Aucune modification du moteur Trophées, des XP, des sessions ni des sources Garmin/Strava.
-- Les actions serveur exigent un compte Supabase authentifie et un profil VERIFIE par Dopamine.
BEGIN;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
DO $$
BEGIN
 IF to_regprocedure('public.dopamine_is_profile_verified_v97(uuid)') IS NULL THEN
  RAISE EXCEPTION 'Preflight V9.31: fonction public.dopamine_is_profile_verified_v97(uuid) absente. Ne pas installer les groupes.';
 END IF;
 IF to_regclass('public.dopamine_community_segments') IS NULL THEN
  RAISE EXCEPTION 'Preflight V9.31: dopamine_community_segments absente.';
 END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.dopamine_groups_v931 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 4 AND 80),
 description text NOT NULL DEFAULT '' CHECK (char_length(description) <= 600),
 city text NOT NULL DEFAULT '' CHECK (char_length(city) <= 90),
 department text NOT NULL DEFAULT '' CHECK (char_length(department) <= 90),
 sport text NOT NULL DEFAULT 'multisport' CHECK (sport IN ('course','velo','natation','marche','hiit','autres','competition','triathlon','multisport')),
 visibility text NOT NULL CHECK (visibility IN ('open','private')),
 join_policy text NOT NULL DEFAULT 'approval' CHECK (join_policy IN ('approval','instant')),
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dgr931_groups_city_idx ON public.dopamine_groups_v931 (lower(city));
CREATE INDEX IF NOT EXISTS dgr931_groups_sport_idx ON public.dopamine_groups_v931 (sport);

CREATE TABLE IF NOT EXISTS public.dopamine_group_members_v931 (
 group_id uuid NOT NULL REFERENCES public.dopamine_groups_v931(id) ON DELETE CASCADE,
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 status text NOT NULL CHECK (status IN ('accepted','pending','invited','rejected')),
 role text NOT NULL CHECK (role IN ('owner','moderator','member')) DEFAULT 'member',
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY (group_id,user_id)
);
CREATE INDEX IF NOT EXISTS dgr931_member_user_idx ON public.dopamine_group_members_v931 (user_id,status);

-- Helpers: SECURITY DEFINER, search_path explicite. Pas d'API pour modifier un autre compte.
CREATE OR REPLACE FUNCTION public.dopamine_group_is_member_v931(p_group uuid,p_accepted_only boolean DEFAULT true)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.dopamine_group_members_v931 m
 WHERE m.group_id=p_group AND m.user_id=auth.uid() AND (NOT p_accepted_only OR m.status='accepted'))
$$;
CREATE OR REPLACE FUNCTION public.dopamine_group_is_manager_v931(p_group uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM public.dopamine_group_members_v931 m
 WHERE m.group_id=p_group AND m.user_id=auth.uid() AND m.status='accepted' AND m.role IN ('owner','moderator'))
$$;
REVOKE ALL ON FUNCTION public.dopamine_group_is_member_v931(uuid,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.dopamine_group_is_manager_v931(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dopamine_group_is_member_v931(uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.dopamine_group_is_manager_v931(uuid) TO authenticated;

CREATE TABLE IF NOT EXISTS public.dopamine_group_posts_v931 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES public.dopamine_groups_v931(id) ON DELETE CASCADE,
 author_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 kind text NOT NULL DEFAULT 'message' CHECK(kind IN ('message','record')),
 content text NOT NULL CHECK (char_length(btrim(content)) BETWEEN 1 AND 1200),
 segment_id uuid,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dgr931_posts_group_idx ON public.dopamine_group_posts_v931(group_id,created_at DESC);
CREATE TABLE IF NOT EXISTS public.dopamine_group_events_v931 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES public.dopamine_groups_v931(id) ON DELETE CASCADE,
 creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 4 AND 100),
 start_at timestamptz NOT NULL,
 city text NOT NULL DEFAULT '' CHECK(char_length(city)<=90),
 notes text NOT NULL DEFAULT '' CHECK(char_length(notes)<=500),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dgr931_events_idx ON public.dopamine_group_events_v931(group_id,start_at);
CREATE TABLE IF NOT EXISTS public.dopamine_group_challenges_v931 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES public.dopamine_groups_v931(id) ON DELETE CASCADE,
 creator_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 4 AND 100),
 metric text NOT NULL CHECK(metric IN ('distance_km','duration_min','sessions')),
 target_value integer NOT NULL CHECK(target_value BETWEEN 1 AND 999999),
 starts_on date NOT NULL,
 ends_on date NOT NULL CHECK(ends_on>=starts_on),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.dopamine_group_segments_v931 (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES public.dopamine_groups_v931(id) ON DELETE CASCADE,
 segment_id uuid NOT NULL,
 added_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(group_id,segment_id)
);

-- RLS actives pour toutes les tables. Les tables ne concedent pas UPDATE/DELETE publics.
ALTER TABLE public.dopamine_groups_v931 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dopamine_group_members_v931 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dopamine_group_posts_v931 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dopamine_group_events_v931 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dopamine_group_challenges_v931 ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dopamine_group_segments_v931 ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS dgr931_groups_read ON public.dopamine_groups_v931;
CREATE POLICY dgr931_groups_read ON public.dopamine_groups_v931 FOR SELECT TO authenticated
USING (public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND (
 visibility='open' OR created_by=auth.uid() OR public.dopamine_group_is_member_v931(id,false)));
DROP POLICY IF EXISTS dgr931_members_read ON public.dopamine_group_members_v931;
CREATE POLICY dgr931_members_read ON public.dopamine_group_members_v931 FOR SELECT TO authenticated
USING (public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND (
 user_id=auth.uid() OR public.dopamine_group_is_manager_v931(group_id)));

DROP POLICY IF EXISTS dgr931_posts_read ON public.dopamine_group_posts_v931;
CREATE POLICY dgr931_posts_read ON public.dopamine_group_posts_v931 FOR SELECT TO authenticated
USING (public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND public.dopamine_group_is_member_v931(group_id,true));
DROP POLICY IF EXISTS dgr931_posts_insert ON public.dopamine_group_posts_v931;
CREATE POLICY dgr931_posts_insert ON public.dopamine_group_posts_v931 FOR INSERT TO authenticated
WITH CHECK (author_id=auth.uid() AND public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND public.dopamine_group_is_member_v931(group_id,true));
DROP POLICY IF EXISTS dgr931_posts_delete ON public.dopamine_group_posts_v931;
CREATE POLICY dgr931_posts_delete ON public.dopamine_group_posts_v931 FOR DELETE TO authenticated
USING (author_id=auth.uid() OR public.dopamine_group_is_manager_v931(group_id));

DROP POLICY IF EXISTS dgr931_events_read ON public.dopamine_group_events_v931;
CREATE POLICY dgr931_events_read ON public.dopamine_group_events_v931 FOR SELECT TO authenticated
USING (public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND public.dopamine_group_is_member_v931(group_id,true));
DROP POLICY IF EXISTS dgr931_events_insert ON public.dopamine_group_events_v931;
CREATE POLICY dgr931_events_insert ON public.dopamine_group_events_v931 FOR INSERT TO authenticated
WITH CHECK (creator_id=auth.uid() AND public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND public.dopamine_group_is_member_v931(group_id,true));
DROP POLICY IF EXISTS dgr931_challenges_read ON public.dopamine_group_challenges_v931;
CREATE POLICY dgr931_challenges_read ON public.dopamine_group_challenges_v931 FOR SELECT TO authenticated
USING (public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND public.dopamine_group_is_member_v931(group_id,true));
DROP POLICY IF EXISTS dgr931_challenges_insert ON public.dopamine_group_challenges_v931;
CREATE POLICY dgr931_challenges_insert ON public.dopamine_group_challenges_v931 FOR INSERT TO authenticated
WITH CHECK (creator_id=auth.uid() AND public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND public.dopamine_group_is_member_v931(group_id,true));
DROP POLICY IF EXISTS dgr931_segments_read ON public.dopamine_group_segments_v931;
CREATE POLICY dgr931_segments_read ON public.dopamine_group_segments_v931 FOR SELECT TO authenticated
USING (public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND public.dopamine_group_is_member_v931(group_id,true));

-- Autorisation de segment : validation serveur requise pour etre associe a un groupe.
CREATE OR REPLACE FUNCTION public.dopamine_group_segment_guard_v931()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF NEW.added_by IS DISTINCT FROM auth.uid()
 OR public.dopamine_is_profile_verified_v97(auth.uid()) IS DISTINCT FROM TRUE
 OR public.dopamine_group_is_member_v931(NEW.group_id,true) IS DISTINCT FROM TRUE THEN
  RAISE EXCEPTION 'Association de segment non autorisee';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.dopamine_community_segments c
   WHERE c.id=NEW.segment_id AND c.review_status IN ('approved','legacy') AND c.is_active IS TRUE) THEN
  RAISE EXCEPTION 'Segment non approuve ou inactif';
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS dgr931_segment_insert_guard ON public.dopamine_group_segments_v931;
CREATE TRIGGER dgr931_segment_insert_guard BEFORE INSERT ON public.dopamine_group_segments_v931 FOR EACH ROW EXECUTE FUNCTION public.dopamine_group_segment_guard_v931();
DROP POLICY IF EXISTS dgr931_segments_insert ON public.dopamine_group_segments_v931;
CREATE POLICY dgr931_segments_insert ON public.dopamine_group_segments_v931 FOR INSERT TO authenticated
WITH CHECK (added_by=auth.uid() AND public.dopamine_is_profile_verified_v97(auth.uid()) IS TRUE AND public.dopamine_group_is_member_v931(group_id,true));

REVOKE ALL ON public.dopamine_groups_v931,public.dopamine_group_members_v931,public.dopamine_group_posts_v931,public.dopamine_group_events_v931,public.dopamine_group_challenges_v931,public.dopamine_group_segments_v931 FROM anon,authenticated;
GRANT SELECT ON public.dopamine_groups_v931,public.dopamine_group_members_v931 TO authenticated;
GRANT SELECT,INSERT,DELETE ON public.dopamine_group_posts_v931 TO authenticated;
GRANT SELECT,INSERT ON public.dopamine_group_events_v931,public.dopamine_group_challenges_v931,public.dopamine_group_segments_v931 TO authenticated;

-- Creer un groupe + son membre fondateur en une transaction SQL atomique.
CREATE OR REPLACE FUNCTION public.dopamine_group_create_v931(
 p_name text,p_description text DEFAULT '',p_city text DEFAULT '',p_department text DEFAULT '',p_sport text DEFAULT 'multisport',p_visibility text DEFAULT 'private',p_join_policy text DEFAULT 'approval')
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_uid uuid:=auth.uid();v_id uuid;
BEGIN
 IF v_uid IS NULL OR public.dopamine_is_profile_verified_v97(v_uid) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Profil Dopamine non verifie';END IF;
 IF char_length(btrim(coalesce(p_name,''))) NOT BETWEEN 4 AND 80 OR char_length(coalesce(p_description,''))>600 OR char_length(coalesce(p_city,''))>90 OR char_length(coalesce(p_department,''))>90 THEN RAISE EXCEPTION 'Champs du groupe invalides'; END IF;
 IF p_visibility NOT IN ('open','private') OR p_sport NOT IN ('course','velo','natation','marche','hiit','autres','competition','triathlon','multisport') OR p_join_policy NOT IN ('instant','approval') THEN RAISE EXCEPTION 'Options de groupe invalides';END IF;
 INSERT INTO public.dopamine_groups_v931(created_by,name,description,city,department,sport,visibility,join_policy)
 VALUES(v_uid,btrim(p_name),btrim(coalesce(p_description,'')),btrim(coalesce(p_city,'')),btrim(coalesce(p_department,'')),p_sport,p_visibility,p_join_policy) RETURNING id INTO v_id;
 INSERT INTO public.dopamine_group_members_v931(group_id,user_id,status,role) VALUES(v_id,v_uid,'accepted','owner');
 RETURN v_id;
END $$;
CREATE OR REPLACE FUNCTION public.dopamine_group_join_v931(p_group uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_uid uuid:=auth.uid();v_g public.dopamine_groups_v931%ROWTYPE;v_previous text;v_status text;
BEGIN
 IF v_uid IS NULL OR public.dopamine_is_profile_verified_v97(v_uid) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Profil Dopamine non verifie';END IF;
 SELECT * INTO v_g FROM public.dopamine_groups_v931 WHERE id=p_group FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Groupe non disponible';END IF;
 SELECT status INTO v_previous FROM public.dopamine_group_members_v931 WHERE group_id=p_group AND user_id=v_uid;
 IF v_previous='accepted' THEN RETURN 'accepted';END IF;
 IF v_g.visibility='private' AND v_previous IS DISTINCT FROM 'invited' THEN RAISE EXCEPTION 'Ce groupe prive est accessible sur invitation';END IF;
 v_status:=CASE WHEN v_g.visibility='open' AND v_g.join_policy='instant' OR v_previous='invited' THEN 'accepted' ELSE 'pending' END;
 INSERT INTO public.dopamine_group_members_v931(group_id,user_id,status,role) VALUES(p_group,v_uid,v_status,'member')
 ON CONFLICT(group_id,user_id) DO UPDATE SET status=EXCLUDED.status,updated_at=now()
 WHERE public.dopamine_group_members_v931.role='member';
 RETURN v_status;
END $$;
CREATE OR REPLACE FUNCTION public.dopamine_group_leave_v931(p_group uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_uid uuid:=auth.uid();v_role text;
BEGIN
 IF v_uid IS NULL THEN RAISE EXCEPTION 'Connexion requise';END IF;
 SELECT role INTO v_role FROM public.dopamine_group_members_v931 WHERE group_id=p_group AND user_id=v_uid;
 IF v_role='owner' THEN RAISE EXCEPTION 'Le fondateur doit transferer la responsabilite avant de partir';END IF;
 DELETE FROM public.dopamine_group_members_v931 WHERE group_id=p_group AND user_id=v_uid;
 RETURN FOUND;
END $$;
CREATE OR REPLACE FUNCTION public.dopamine_group_moderate_v931(p_group uuid,p_member uuid,p_accept boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_role text;
BEGIN
 IF auth.uid() IS NULL OR public.dopamine_is_profile_verified_v97(auth.uid()) IS DISTINCT FROM TRUE OR public.dopamine_group_is_manager_v931(p_group) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Autorisation de moderation manquante';END IF;
 SELECT role INTO v_role FROM public.dopamine_group_members_v931 WHERE group_id=p_group AND user_id=p_member;
 IF v_role IS NULL OR v_role<>'member' THEN RAISE EXCEPTION 'Membre introuvable ou role protege';END IF;
 UPDATE public.dopamine_group_members_v931 SET status=CASE WHEN p_accept THEN 'accepted' ELSE 'rejected' END,updated_at=now()
 WHERE group_id=p_group AND user_id=p_member;
 RETURN FOUND;
END $$;
CREATE OR REPLACE FUNCTION public.dopamine_group_invite_v931(p_group uuid,p_target uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF auth.uid() IS NULL OR public.dopamine_is_profile_verified_v97(auth.uid()) IS DISTINCT FROM TRUE OR public.dopamine_group_is_manager_v931(p_group) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Gestion de groupe non autorisee'; END IF;
 IF p_target IS NULL OR p_target=auth.uid() OR public.dopamine_is_profile_verified_v97(p_target) IS DISTINCT FROM TRUE THEN RAISE EXCEPTION 'Profil destinataire indisponible ou non verifie';END IF;
 INSERT INTO public.dopamine_group_members_v931(group_id,user_id,status,role) VALUES(p_group,p_target,'invited','member')
 ON CONFLICT(group_id,user_id) DO UPDATE SET status='invited',updated_at=now()
 WHERE public.dopamine_group_members_v931.role='member' AND public.dopamine_group_members_v931.status IN ('rejected','invited');
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION public.dopamine_group_create_v931(text,text,text,text,text,text,text),public.dopamine_group_join_v931(uuid),public.dopamine_group_leave_v931(uuid),public.dopamine_group_moderate_v931(uuid,uuid,boolean),public.dopamine_group_invite_v931(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.dopamine_group_create_v931(text,text,text,text,text,text,text),public.dopamine_group_join_v931(uuid),public.dopamine_group_leave_v931(uuid),public.dopamine_group_moderate_v931(uuid,uuid,boolean),public.dopamine_group_invite_v931(uuid,uuid) TO authenticated;
COMMIT;