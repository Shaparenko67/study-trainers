-- Study Trainers editor: one owner, one verified Auth session. No browser grants.
begin;
create schema if not exists study_editor_private;
revoke all on schema study_editor_private from public, anon, authenticated;
create table if not exists study_editor_private.session_grants (
  session_id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  github_id text not null check (github_id = '187179572'),
  granted_at timestamptz not null default now()
);
alter table study_editor_private.session_grants enable row level security;
revoke all on table study_editor_private.session_grants from public, anon, authenticated;

-- Read-only inspection of Supabase-managed auth tables; no trigger or mutation there.
create or replace function study_editor_private.live_owner(p_session uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from auth.sessions s
    join auth.identities i on i.user_id = s.user_id
    where s.id = p_session and s.user_id = p_user
      and (s.not_after is null or s.not_after > now())
      and i.provider = 'github' and i.provider_id = '187179572'
  );
$$;
revoke all on function study_editor_private.live_owner(uuid,uuid) from public, anon, authenticated;

create or replace function public.study_editor_bind_session(p_session uuid, p_user uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not study_editor_private.live_owner(p_session, p_user) then return false; end if;
  delete from study_editor_private.session_grants g
    where g.user_id = p_user and not study_editor_private.live_owner(g.session_id, g.user_id);
  insert into study_editor_private.session_grants(session_id,user_id,github_id)
    values(p_session,p_user,'187179572')
    on conflict(session_id) do nothing;
  return exists(select 1 from study_editor_private.session_grants g
    where g.session_id=p_session and g.user_id=p_user and g.github_id='187179572');
end;
$$;

create or replace function public.study_editor_has_session(p_session uuid, p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select study_editor_private.live_owner(p_session,p_user) and exists (
    select 1 from study_editor_private.session_grants g
    where g.session_id=p_session and g.user_id=p_user and g.github_id='187179572'
  );
$$;

create or replace function public.study_editor_revoke_session(p_session uuid, p_user uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from study_editor_private.session_grants g where g.session_id=p_session and g.user_id=p_user;
  return true;
end;
$$;
revoke all on function public.study_editor_bind_session(uuid,uuid) from public, anon, authenticated;
revoke all on function public.study_editor_has_session(uuid,uuid) from public, anon, authenticated;
revoke all on function public.study_editor_revoke_session(uuid,uuid) from public, anon, authenticated;
grant execute on function public.study_editor_bind_session(uuid,uuid) to service_role;
grant execute on function public.study_editor_has_session(uuid,uuid) to service_role;
grant execute on function public.study_editor_revoke_session(uuid,uuid) to service_role;
commit;
