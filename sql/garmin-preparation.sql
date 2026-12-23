-- Optional staging only. No public RPC, grants to athletes, token values or session updates.
begin;
create schema ad_garmin_stage;
revoke all on schema ad_garmin_stage from public,anon,authenticated;
create table ad_garmin_stage.links(
 owner_id uuid primary key references auth.users(id) on delete restrict,
 subject text not null unique check(length(trim(subject)) between 1 and 200),
 vault_ref text not null unique, active boolean not null default false,
 linked_at timestamptz not null default now()
);
create table ad_garmin_stage.inbox(
 owner_id uuid references ad_garmin_stage.links(owner_id) on delete cascade,
 activity_id text check(length(trim(activity_id)) between 1 and 200),
 received_at timestamptz not null default now(),
 status text not null default 'pending' check(status in ('pending','review','existing','candidate')),
 primary key(owner_id,activity_id)
);
create table ad_garmin_stage.requests(
 owner_id uuid references auth.users(id) on delete restrict,
 scope text check(scope in ('disconnect','garmin','account')),
 requested_at timestamptz not null default now(),
 primary key(owner_id,scope)
);
alter table ad_garmin_stage.links enable row level security;
alter table ad_garmin_stage.inbox enable row level security;
alter table ad_garmin_stage.requests enable row level security;
revoke all on all tables in schema ad_garmin_stage from public,anon,authenticated;
create function ad_garmin_stage.enqueue(p_subject text,p_activity text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare u uuid;
begin
 select owner_id into u from ad_garmin_stage.links where subject=p_subject and active for update;
 if not found then return false; end if;
 insert into ad_garmin_stage.inbox(owner_id,activity_id) values(u,p_activity) on conflict do nothing;
 return found;
end; $$;
create function ad_garmin_stage.freeze(p_owner uuid,p_scope text) returns void
language plpgsql security invoker set search_path='' as $$
begin
 update ad_garmin_stage.links set active=false where owner_id=p_owner;
 insert into ad_garmin_stage.requests(owner_id,scope) values(p_owner,p_scope) on conflict do nothing;
end; $$;
revoke all on all functions in schema ad_garmin_stage from public,anon,authenticated;
commit;
