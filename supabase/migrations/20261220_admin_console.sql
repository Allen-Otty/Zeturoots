-- ZetuRoots admin console: artist applications, user directory, roles, suspension, audit log.
-- STATUS: APPLIED to project crnxvsejmnfgutvyiesx on 2026-12-20 with owner approval. Independent of the Phase 1 draft (no verified_artist dependency).
-- Suspension uses auth.users.banned_until, so a suspended person cannot sign in or refresh a session.
-- Existing access tokens can stay valid until they expire (about an hour).

create or replace function public.zr_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- Artist applications ------------------------------------------------------------------------
create table if not exists public.artist_applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  stage_name text not null check (length(stage_name) between 2 and 80),
  county text check (county is null or length(county) <= 60),
  country text not null default 'KE' check (length(country) = 2),
  links text not null check (length(links) between 5 and 1000),   -- official profile / channel links, one per line
  message text check (message is null or length(message) <= 600),
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  note text check (note is null or length(note) <= 300),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now());
create unique index if not exists artist_applications_one_pending on public.artist_applications(user_id) where status = 'pending';
create index if not exists artist_applications_status_idx on public.artist_applications(status, created_at);
alter table public.artist_applications enable row level security;
drop policy if exists "read own or admin applications" on public.artist_applications;
create policy "read own or admin applications" on public.artist_applications for select
  using (user_id = (select auth.uid()) or public.zr_is_admin());
-- No insert/update/delete policies: all writes go through the functions below.

-- Audit log ----------------------------------------------------------------------------------
create table if not exists public.admin_audit_log (
  id bigint generated always as identity primary key,
  admin_id uuid not null references public.profiles(id),
  action text not null, target_user uuid, detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now());
alter table public.admin_audit_log enable row level security;
drop policy if exists "admins read audit log" on public.admin_audit_log;
create policy "admins read audit log" on public.admin_audit_log for select using (public.zr_is_admin());

-- A signed-in person applies (one pending application at a time) ------------------------------
create or replace function public.submit_artist_application(p_stage_name text, p_county text, p_country text, p_links text, p_message text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r text; new_id uuid;
begin
  if uid is null then raise exception 'sign in required'; end if;
  select role into r from public.profiles where id = uid;
  if r is null then raise exception 'profile not found'; end if;
  if r in ('artist','admin') then raise exception 'this account is already approved'; end if;
  if exists (select 1 from public.artist_applications where user_id = uid and status = 'pending') then raise exception 'you already have an application waiting'; end if;
  if exists (select 1 from public.artist_applications where user_id = uid and status = 'rejected' and reviewed_at > now() - interval '7 days') then
    raise exception 'please wait a few days before applying again'; end if;
  insert into public.artist_applications (user_id, stage_name, county, country, links, message)
  values (uid, btrim(p_stage_name), nullif(btrim(coalesce(p_county,'')),''), upper(coalesce(nullif(btrim(p_country),''),'KE')), btrim(p_links), nullif(btrim(coalesce(p_message,'')),''))
  returning id into new_id;
  return new_id;
end $$;

-- Admin: decide an application ------------------------------------------------------------------
create or replace function public.review_artist_application(p_id uuid, p_decision text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.artist_applications;
begin
  if not public.zr_is_admin() then raise exception 'admins only'; end if;
  if p_decision not in ('approved','rejected') then raise exception 'decision must be approved or rejected'; end if;
  select * into a from public.artist_applications where id = p_id and status = 'pending' for update;
  if not found then raise exception 'application not found or already reviewed'; end if;
  update public.artist_applications set status = p_decision, note = left(p_note, 300), reviewed_by = auth.uid(), reviewed_at = now() where id = p_id;
  if p_decision = 'approved' then
    update public.profiles set role = 'artist', display_name = coalesce(nullif(display_name,''), a.stage_name) where id = a.user_id and role = 'fan';
  end if;
  insert into public.notifications (user_id, kind, payload) values (a.user_id, 'artist_application',
    jsonb_build_object('decision', p_decision, 'note', left(p_note, 300)));
  insert into public.admin_audit_log (admin_id, action, target_user, detail)
  values (auth.uid(), 'application_' || p_decision, a.user_id, jsonb_build_object('application', p_id, 'note', left(p_note, 300)));
end $$;

-- Admin: user directory (includes email and suspension state, which profiles do not expose) --------
create or replace function public.admin_list_users(p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, display_name text, email text, role text, county text, created_at timestamptz, last_sign_in_at timestamptz, suspended boolean)
language plpgsql stable security definer set search_path = '' as $$
declare q text := nullif(btrim(coalesce(p_search,'')),'');
begin
  if not public.zr_is_admin() then raise exception 'admins only'; end if;
  if q is not null then q := '%' || replace(replace(replace(q, '\', '\\'), '%', '\%'), '_', '\_') || '%'; end if;
  return query
    select p.id, p.display_name, u.email::text, p.role, p.county, p.created_at, u.last_sign_in_at,
           (u.banned_until is not null and u.banned_until > now())
    from public.profiles p join auth.users u on u.id = p.id
    where q is null or p.display_name ilike q or u.email ilike q
    order by p.created_at desc
    limit least(greatest(p_limit,1),100) offset greatest(p_offset,0);
end $$;

-- Admin: change role (never your own, and a note is kept in the audit log) -----------------------
create or replace function public.admin_set_user_role(p_user uuid, p_role text, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare old text;
begin
  if not public.zr_is_admin() then raise exception 'admins only'; end if;
  if p_user = auth.uid() then raise exception 'you cannot change your own role'; end if;
  if p_role not in ('fan','artist','dj','organizer','admin') then raise exception 'unknown role'; end if;
  select role into old from public.profiles where id = p_user for update;
  if old is null then raise exception 'user not found'; end if;
  update public.profiles set role = p_role where id = p_user;
  insert into public.admin_audit_log (admin_id, action, target_user, detail)
  values (auth.uid(), 'role_change', p_user, jsonb_build_object('from', old, 'to', p_role, 'note', left(p_note, 300)));
end $$;

-- Admin: suspend or reinstate (cannot target yourself or another admin) ---------------------------
create or replace function public.admin_set_user_suspended(p_user uuid, p_suspended boolean, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare r text;
begin
  if not public.zr_is_admin() then raise exception 'admins only'; end if;
  if p_user = auth.uid() then raise exception 'you cannot suspend yourself'; end if;
  select role into r from public.profiles where id = p_user;
  if r is null then raise exception 'user not found'; end if;
  if r = 'admin' then raise exception 'change this admin to another role first'; end if;
  update auth.users set banned_until = case when p_suspended then 'infinity'::timestamptz end where id = p_user;
  insert into public.admin_audit_log (admin_id, action, target_user, detail)
  values (auth.uid(), case when p_suspended then 'suspend' else 'reinstate' end, p_user, jsonb_build_object('note', left(p_note, 300)));
end $$;

create or replace function public.admin_recent_actions(p_limit int default 30)
returns table (id bigint, admin_name text, action text, target_name text, detail jsonb, created_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.zr_is_admin() then raise exception 'admins only'; end if;
  return query select l.id, a.display_name, l.action, t.display_name, l.detail, l.created_at
    from public.admin_audit_log l left join public.profiles a on a.id = l.admin_id left join public.profiles t on t.id = l.target_user
    order by l.id desc limit least(greatest(p_limit,1),100);
end $$;

-- Explicit grants: signed-in only. Each admin function also checks the caller's role.
do $$ declare f text; begin
  foreach f in array array[
    'zr_is_admin()','submit_artist_application(text,text,text,text,text)','review_artist_application(uuid,text,text)',
    'admin_list_users(text,int,int)','admin_set_user_role(uuid,text,text)','admin_set_user_suspended(uuid,boolean,text)','admin_recent_actions(int)']
  loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
