-- A LA DOPAMINE V9.42 - Administration: propre segment et sens A/B.
-- A executer dans Supabase SQL Editor. Les simples moderateurs ne recoivent AUCUN nouveau droit.
-- Cette migration ne modifie aucun resultat sportif ou XP.
begin;
create table if not exists public.dopamine_segment_admin_self_audit_v942 (
 id bigint generated always as identity primary key,
 reviewer_id uuid not null,
 target_kind text not null check (target_kind in ('community_segment','pair_direction')),
 target_id text not null,
 decision text not null,
 prior_status text,
 resulting_status text not null,
 note text not null,
 prior_revision bigint,
 decided_at timestamptz not null default now()
);
alter table public.dopamine_segment_admin_self_audit_v942 enable row level security;
revoke all on public.dopamine_segment_admin_self_audit_v942 from public, anon, authenticated;
revoke all on sequence public.dopamine_segment_admin_self_audit_v942_id_seq from public, anon, authenticated;

create or replace function public.dcs_admin_review_own_pair_v942(
 p_proposal_id text, p_action text, p_note text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
 v_caller uuid := auth.uid();
 v_role text;
 v_proposal public.dopamine_segment_pair_proposals%rowtype;
 v_pair public.dopamine_segment_pairs%rowtype;
 v_new_status text;
 v_note text := btrim(coalesce(p_note,''));
begin
 if v_caller is null then raise exception 'Connexion necessaire.' using errcode='42501'; end if;
 select role into v_role from public.dopamine_segment_reviewers where user_id=v_caller;
 if v_role is distinct from 'admin' then
   raise exception 'Seul un administrateur confirme peut examiner sa propre proposition.' using errcode='42501';
 end if;
 if p_action not in ('approve','needs_changes','reject') then
   raise exception 'Decision invalide.' using errcode='22023';
 end if;
 if length(v_note)<20 or length(v_note)>1200 then
   raise exception 'Justification administrative : 20 a 1200 caracteres.' using errcode='22023';
 end if;
 select * into v_proposal from public.dopamine_segment_pair_proposals
  where id::text=p_proposal_id for update;
 if not found then raise exception 'Sens de segment introuvable.' using errcode='P0002'; end if;
 select * into v_pair from public.dopamine_segment_pairs
  where id=v_proposal.pair_id for update;
 if not found or v_pair.created_by is distinct from v_caller then
   raise exception 'Ce sens doit appartenir a l administrateur connecte.' using errcode='42501';
 end if;
 if v_proposal.review_status not in ('pending','needs_changes') then
   raise exception 'Ce sens a deja recu une decision definitive.' using errcode='P0001';
 end if;
 if v_proposal.direction not in ('A_B','B_A') then
   raise exception 'Direction invalide.' using errcode='22023';
 end if;
 if p_action='approve' then
   if length(btrim(coalesce(v_proposal.title,'')))<3 then
     raise exception 'Titre trop court pour validation.' using errcode='22023';
   end if;
   if v_pair.sport not in ('course','velo') or
      (v_pair.sport='course' and (v_proposal.distance_m<300 or v_proposal.distance_m>42200)) or
      (v_pair.sport='velo' and (v_proposal.distance_m<500 or v_proposal.distance_m>150000)) or v_proposal.distance_m is null then
     raise exception 'Distance hors limites pour la discipline.' using errcode='22023';
   end if;
   if jsonb_typeof(to_jsonb(v_proposal.points)) is distinct from 'array' then
     raise exception 'Trace GPS invalide.' using errcode='22023';
   end if;
   if jsonb_array_length(to_jsonb(v_proposal.points))<2 then
     raise exception 'Le trace GPS doit comporter au moins deux points.' using errcode='22023';
   end if;
 end if;
 v_new_status := case p_action when 'approve' then 'approved' when 'needs_changes' then 'needs_changes' else 'rejected' end;
 update public.dopamine_segment_pair_proposals
  set review_status=v_new_status,review_note=v_note,reviewed_at=now()
  where id=v_proposal.id;
 insert into public.dopamine_segment_admin_self_audit_v942
  (reviewer_id,target_kind,target_id,decision,prior_status,resulting_status,note)
 values (v_caller,'pair_direction',v_proposal.id::text,p_action,v_proposal.review_status,v_new_status,v_note);
 return jsonb_build_object('ok',true,'published',false,'review_status',v_new_status,'admin_self_review',true);
end;
$$;
revoke all on function public.dcs_admin_review_own_pair_v942(text,text,text) from public;
grant execute on function public.dcs_admin_review_own_pair_v942(text,text,text) to authenticated;

create or replace function public.dcs_admin_review_own_segment_v942(
 p_segment_id text, p_action text, p_note text, p_expected_revision integer, p_checks jsonb
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
 v_caller uuid := auth.uid();
 v_role text;
 v_segment public.dopamine_community_segments%rowtype;
 v_note text := btrim(coalesce(p_note,''));
 v_new_status text;
 v_check text;
begin
 if v_caller is null then raise exception 'Connexion necessaire.' using errcode='42501'; end if;
 select role into v_role from public.dopamine_segment_reviewers where user_id=v_caller;
 if v_role is distinct from 'admin' then
   raise exception 'Auto-validation reservee au role administrateur Supabase.' using errcode='42501';
 end if;
 if p_action not in ('approve','reject') then
   raise exception 'Decision interdite pour cette auto-revue.' using errcode='22023';
 end if;
 if length(v_note)<20 or length(v_note)>500 then
   raise exception 'Decision motivee : 20 a 500 caracteres.' using errcode='22023';
 end if;
 select * into v_segment from public.dopamine_community_segments
  where id::text=p_segment_id for update;
 if not found then raise exception 'Segment introuvable.' using errcode='P0002'; end if;
 if v_segment.created_by is distinct from v_caller then
   raise exception 'Le segment doit appartenir a l administrateur connecte.' using errcode='42501';
 end if;
 if v_segment.is_active is distinct from true or v_segment.review_status not in ('pending','legacy') then
   raise exception 'Segment non eligible a la validation.' using errcode='P0001';
 end if;
 if coalesce(v_segment.review_revision,0)<>coalesce(p_expected_revision,0) then
   raise exception 'Revision modifiee : recharge la fiche segment.' using errcode='40001';
 end if;
 if p_action='approve' then
   if length(btrim(coalesce(v_segment.title,'')))<3 then
     raise exception 'Titre trop court pour validation.' using errcode='22023';
   end if;
   if v_segment.sport not in ('course','velo') or
      (v_segment.sport='course' and (v_segment.distance_m<300 or v_segment.distance_m>42200)) or
      (v_segment.sport='velo' and (v_segment.distance_m<500 or v_segment.distance_m>150000)) or v_segment.distance_m is null then
     raise exception 'Distance hors limites pour la discipline.' using errcode='22023';
   end if;
   if jsonb_typeof(to_jsonb(v_segment.points)) is distinct from 'array' then
     raise exception 'Trace GPS invalide.' using errcode='22023';
   end if;
   if jsonb_array_length(to_jsonb(v_segment.points))<2 then
     raise exception 'Le trace GPS doit comporter au moins deux points.' using errcode='22023';
   end if;
   foreach v_check in array array['name','distance','points','danger','privacy','duplicates'] loop
     if coalesce(p_checks ->> v_check,'false')<>'true' then
       raise exception 'Les six controles sont obligatoires pour approuver.' using errcode='22023';
     end if;
   end loop;
 end if;
 v_new_status := case when p_action='approve' then 'approved' else 'rejected' end;
 update public.dopamine_community_segments
   set review_status=v_new_status, review_note=v_note, reviewed_at=now(),
       review_revision=coalesce(review_revision,0)+1
   where id=v_segment.id;
 insert into public.dopamine_segment_admin_self_audit_v942
   (reviewer_id,target_kind,target_id,decision,prior_status,resulting_status,note,prior_revision)
 values (v_caller,'community_segment',v_segment.id::text,p_action,v_segment.review_status,v_new_status,v_note,v_segment.review_revision);
 return jsonb_build_object('ok',true,'review_status',v_new_status,'admin_self_review',true);
end;
$$;
revoke all on function public.dcs_admin_review_own_segment_v942(text,text,text,integer,jsonb) from public;
grant execute on function public.dcs_admin_review_own_segment_v942(text,text,text,integer,jsonb) to authenticated;

-- Modification du nom en attente : créateur OU administrateur, sans modifier la trace GPS.
create or replace function public.dcs_edit_pair_title_v942(
 p_proposal_id text, p_title text
) returns jsonb
language plpgsql security definer
set search_path = pg_catalog, public
as $
declare
 v_caller uuid := auth.uid();
 v_role text;
 v_proposal public.dopamine_segment_pair_proposals%rowtype;
 v_pair public.dopamine_segment_pairs%rowtype;
 v_title text := btrim(coalesce(p_title,''));
begin
 if v_caller is null then raise exception 'Connexion necessaire.' using errcode='42501'; end if;
 if length(v_title)<3 or length(v_title)>100 then
   raise exception 'Le nom doit contenir 3 a 100 caracteres.' using errcode='22023';
 end if;
 select * into v_proposal from public.dopamine_segment_pair_proposals
  where id::text = p_proposal_id for update;
 if not found then raise exception 'Proposition introuvable.' using errcode='P0002'; end if;
 select * into v_pair from public.dopamine_segment_pairs where id=v_proposal.pair_id for update;
 if not found then raise exception 'Paire introuvable.' using errcode='P0002'; end if;
 select role into v_role from public.dopamine_segment_reviewers where user_id=v_caller;
 if v_pair.created_by is distinct from v_caller and v_role is distinct from 'admin' then
   raise exception 'Seul le createur ou un administrateur peut modifier le nom.' using errcode='42501';
 end if;
 if v_proposal.review_status not in ('pending','needs_changes') then
   raise exception 'Modification indisponible sur un sens deja valide ou refuse.' using errcode='P0001';
 end if;
 update public.dopamine_segment_pair_proposals set title=v_title where id=v_proposal.id;
 insert into public.dopamine_segment_admin_self_audit_v942
   (reviewer_id,target_kind,target_id,decision,prior_status,resulting_status,note)
 values (v_caller,'pair_direction',v_proposal.id::text,'edit_title',v_proposal.review_status,
   v_proposal.review_status,'Ancien nom : '||left(coalesce(v_proposal.title,''),100)||' ; nouveau : '||v_title);
 return jsonb_build_object('ok',true,'published',false,'title',v_title);
end;
$;
revoke all on function public.dcs_edit_pair_title_v942(text,text) from public;
grant execute on function public.dcs_edit_pair_title_v942(text,text) to authenticated;

commit;
-- Controle du role reel (la session SQL Editor ne fournit pas auth.uid()) :
-- select user_id,role from public.dopamine_segment_reviewers order by role,user_id;
-- Identifier le UUID dans Supabase Authentication > Users. Ne jamais identifier un admin par pseudo.
