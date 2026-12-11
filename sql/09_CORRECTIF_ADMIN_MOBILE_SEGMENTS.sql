-- A LA DOPAMINE / correctif 2026-12-11 / V9.29
-- Installer sur base de test apres sauvegarde et audit.
-- Autorise l'admin (pas le moderateur) a decider sur ses segments avec TOTP et note.
-- Ne publie aucun segment public, chrono ni XP.
BEGIN;
DO $check$
BEGIN
 IF to_regclass('public.dopamine_segment_pair_proposals') IS NULL OR
    to_regclass('public.dopamine_segment_pair_review_log_v927') IS NULL OR
    to_regclass('public.dopamine_segment_pairs') IS NULL OR
    to_regclass('public.dopamine_segment_reviewers') IS NULL OR
    to_regprocedure('public.dcs_is_reviewer()') IS NULL THEN
  RAISE EXCEPTION 'Pre-requis SQL06/SQL07 absents';
 END IF;
END;
$check$;

CREATE OR REPLACE FUNCTION public.dcs_review_pair_proposal_v927(
 p_proposal_id uuid,p_action text,p_note text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE
 v_actor uuid:=auth.uid();
 v_owner uuid;
 v_role text;
 v_pair uuid;
 v_previous text;
 v_new text;
 v_pair_status text;
 v_pair_current text;
 v_note text:=NULLIF(pg_catalog.btrim(COALESCE(p_note,'')),'');
 v_approved integer;
 v_rejected integer;
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL
    OR NOT public.dcs_is_reviewer() THEN
  RAISE EXCEPTION 'Moderateur authentifie requis' USING ERRCODE='42501';
 END IF;
 IF COALESCE(auth.jwt()->>'aal','')<>'aal2' THEN
  RAISE EXCEPTION 'Double authentification TOTP requise' USING ERRCODE='42501';
 END IF;
 SELECT role INTO v_role FROM public.dopamine_segment_reviewers
 WHERE user_id=v_actor;
 IF v_role NOT IN ('admin','moderator','validator') OR v_role IS NULL THEN
  RAISE EXCEPTION 'Role non autorise' USING ERRCODE='42501';
 END IF;
 IF p_action IS NULL OR p_action NOT IN ('approve','reject','needs_changes') THEN
  RAISE EXCEPTION 'Action invalide';
 END IF;
 IF (p_action IN ('reject','needs_changes')
    AND (v_note IS NULL OR char_length(v_note)<5))
    OR char_length(COALESCE(v_note,''))>1200 THEN
  RAISE EXCEPTION 'Justification requise (5 a 1200 caracteres)';
 END IF;
 SELECT pr.pair_id,pr.review_status,p.created_by,p.submission_status
 INTO v_pair,v_previous,v_owner,v_pair_current
 FROM public.dopamine_segment_pair_proposals pr
 JOIN public.dopamine_segment_pairs p ON p.id=pr.pair_id
 WHERE pr.id=p_proposal_id FOR UPDATE OF pr;
 IF NOT FOUND THEN RAISE EXCEPTION 'Proposition introuvable'; END IF;
 IF v_actor=v_owner AND v_role<>'admin' THEN
  RAISE EXCEPTION 'Un moderateur ne peut pas valider son propre segment' USING ERRCODE='42501';
 END IF;
 IF v_actor=v_owner AND (v_note IS NULL OR char_length(v_note)<20) THEN
  RAISE EXCEPTION 'Admin : motif de 20 caracteres minimum pour son segment';
 END IF;
 IF v_pair_current IN ('withdrawn','rejected') THEN
  RAISE EXCEPTION 'Paire retiree ou deja refusee';
 END IF;
 IF v_previous NOT IN ('pending','needs_changes') THEN
  RAISE EXCEPTION 'Decision deja prise : %',v_previous;
 END IF;
 v_new:=CASE p_action WHEN 'approve' THEN 'approved'
  WHEN 'reject' THEN 'rejected' ELSE 'needs_changes' END;
 UPDATE public.dopamine_segment_pair_proposals
 SET review_status=v_new,review_note=v_note,
     reviewed_by=v_actor,reviewed_at=now()
 WHERE id=p_proposal_id;
 INSERT INTO public.dopamine_segment_pair_review_log_v927(
  proposal_id,pair_id,reviewer_id,action,previous_status,new_status,note
 ) VALUES (p_proposal_id,v_pair,v_actor,p_action,v_previous,v_new,v_note);
 SELECT
  pg_catalog.count(*) FILTER(WHERE review_status='approved')::integer,
  pg_catalog.count(*) FILTER(WHERE review_status='rejected')::integer
 INTO v_approved,v_rejected
 FROM public.dopamine_segment_pair_proposals WHERE pair_id=v_pair;
 v_pair_status:=CASE WHEN v_approved=2 THEN 'approved'
  WHEN v_approved>=1 THEN 'partially_approved'
  WHEN v_rejected=2 THEN 'rejected' ELSE 'submitted' END;
 UPDATE public.dopamine_segment_pairs
 SET submission_status=v_pair_status,updated_at=now()
 WHERE id=v_pair AND submission_status<>'withdrawn';
 RETURN pg_catalog.jsonb_build_object('ok',true,
  'pairId',v_pair,'proposalId',p_proposal_id,
  'directionStatus',v_new,'pairReviewStatus',v_pair_status,'published',false);
END;
$function$;
REVOKE ALL ON FUNCTION public.dcs_review_pair_proposal_v927(uuid,text,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dcs_review_pair_proposal_v927(uuid,text,text)
 TO authenticated;

-- Modification securisee du nom par le proprietaire, avant decision finale.
CREATE OR REPLACE FUNCTION public.dcs_update_own_pair_title_v929(
 p_proposal_id uuid,p_title text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $function$
DECLARE
 v_actor uuid:=auth.uid();
 v_owner uuid;
 v_pair uuid;
 v_status text;
 v_pair_status text;
 v_title text:=pg_catalog.btrim(COALESCE(p_title,''));
BEGIN
 IF auth.role() IS DISTINCT FROM 'authenticated' OR v_actor IS NULL THEN
  RAISE EXCEPTION 'Connexion requise' USING ERRCODE='42501';
 END IF;
 IF char_length(v_title) NOT BETWEEN 3 AND 100 THEN
  RAISE EXCEPTION 'Nom de 3 a 100 caracteres requis';
 END IF;
 SELECT pr.pair_id,pr.review_status,p.created_by,p.submission_status
 INTO v_pair,v_status,v_owner,v_pair_status
 FROM public.dopamine_segment_pair_proposals pr
 JOIN public.dopamine_segment_pairs p ON p.id=pr.pair_id
 WHERE pr.id=p_proposal_id FOR UPDATE OF pr;
 IF NOT FOUND THEN RAISE EXCEPTION 'Proposition introuvable'; END IF;
 IF v_actor<>v_owner THEN
  RAISE EXCEPTION 'Modification reservee au createur' USING ERRCODE='42501';
 END IF;
 IF v_status NOT IN ('pending','needs_changes')
   OR v_pair_status IN ('withdrawn','rejected','approved') THEN
  RAISE EXCEPTION 'Modification interdite apres decision finale';
 END IF;
 UPDATE public.dopamine_segment_pair_proposals
 SET title=v_title,review_status='pending',
     reviewed_by=NULL,reviewed_at=NULL,review_note=NULL
 WHERE id=p_proposal_id;
 RETURN pg_catalog.jsonb_build_object('ok',true,
  'proposalId',p_proposal_id,'pairId',v_pair,
  'reviewStatus','pending','published',false);
END;
$function$;
REVOKE ALL ON FUNCTION public.dcs_update_own_pair_title_v929(uuid,text)
 FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.dcs_update_own_pair_title_v929(uuid,text)
 TO authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
