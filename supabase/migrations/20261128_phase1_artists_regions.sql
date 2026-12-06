-- ZetuRoots Phase 1: verified artists, credited ownership, regions, safer gifts and plays.
-- STATUS: DRAFT for owner approval. Not applied. Safe to re-run (idempotent where possible).
-- Review points are marked  -- REVIEW:

-- 0. Helper -------------------------------------------------------------------------------
create or replace function public.zr_is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- 1. Settings (no hardcoded business numbers) -----------------------------------------------
create table if not exists public.app_settings (
  key text primary key, value text not null, note text, updated_at timestamptz not null default now());
alter table public.app_settings enable row level security;
drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read on public.app_settings for select using (true);
drop policy if exists app_settings_admin on public.app_settings;
create policy app_settings_admin on public.app_settings for all using (public.zr_is_admin()) with check (public.zr_is_admin());
-- REVIEW: 70 keeps today's behaviour (artist gets 70% of a gift). Change here, not in code.
insert into public.app_settings (key, value, note) values
  ('artist_share_percent', '70', 'Percent of each gift credited to the artist'),
  ('max_plays_per_session_per_day', '200', 'Plays counted per session key per 24h')
on conflict (key) do nothing;

-- 2. Verified artists ----------------------------------------------------------------------
alter table public.profiles
  add column if not exists country text not null default 'KE',
  add column if not exists verified_artist boolean not null default false,
  add column if not exists verified_at timestamptz,
  add column if not exists verified_by uuid references public.profiles(id);

-- Users must never promote themselves (role, verification). Admins and service role may.
create or replace function public.zr_guard_profile() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.zr_is_admin() then
    if new.role is distinct from old.role or new.verified_artist is distinct from old.verified_artist
       or new.verified_at is distinct from old.verified_at or new.verified_by is distinct from old.verified_by then
      raise exception 'not allowed to change role or verification';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists zr_guard_profile on public.profiles;
create trigger zr_guard_profile before update on public.profiles for each row execute function public.zr_guard_profile();

create or replace function public.set_artist_verified(p_user uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.zr_is_admin() then raise exception 'admin only'; end if;
  update public.profiles set verified_artist = p_verified,
    verified_at = case when p_verified then now() end, verified_by = case when p_verified then auth.uid() end,
    role = case when p_verified and role = 'fan' then 'artist' else role end
  where id = p_user;
end $$;

-- 3. Credited artist on media (who is paid) + rights attestation ----------------------------
alter table public.media_items
  add column if not exists credited_artist_id uuid references public.profiles(id),
  add column if not exists rights_attested_by uuid references public.profiles(id),
  add column if not exists rights_attested_at timestamptz,
  add column if not exists country text;
create index if not exists media_items_credited_idx on public.media_items(credited_artist_id);
create index if not exists media_items_county_idx on public.media_items(county);

-- Do not infer rights from uploader verification.
create or replace function public.zr_media_defaults() returns trigger
language plpgsql security definer set search_path = '' as $$
declare p public.profiles;
begin
  if auth.uid() is not null and not public.zr_is_admin() then
    if new.added_by is distinct from auth.uid() then raise exception 'invalid uploader'; end if;
    if new.credited_artist_id is not null or new.rights_attested_by is not null or new.rights_attested_at is not null then
      raise exception 'artist credit requires admin review';
    end if;
  end if;
  select * into p from public.profiles where id = new.added_by;
  -- Verification alone is not proof of rights; credit requires explicit admin review.
  if new.country is null and p.id is not null then new.country := p.country; end if;
  return new;
end $$;
drop trigger if exists zr_media_defaults on public.media_items;
create trigger zr_media_defaults before insert on public.media_items for each row execute function public.zr_media_defaults();

-- A non-admin cannot assign credit to someone else or change credit afterwards.
create or replace function public.zr_guard_media() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.zr_is_admin() and
     (new.credited_artist_id is distinct from old.credited_artist_id or new.rights_attested_by is distinct from old.rights_attested_by or new.rights_attested_at is distinct from old.rights_attested_at or new.added_by is distinct from old.added_by) then
    raise exception 'not allowed to change artist credit';
  end if;
  return new;
end $$;
drop trigger if exists zr_guard_media on public.media_items;
create trigger zr_guard_media before update on public.media_items for each row execute function public.zr_guard_media();

-- Admin links a catalogue item to the real, verified artist (after they have been confirmed).
create or replace function public.assign_media_artist(p_media uuid, p_artist uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.zr_is_admin() then raise exception 'admin only'; end if;
  if not exists (select 1 from public.profiles where id = p_artist and verified_artist) then raise exception 'artist is not verified'; end if;
  update public.media_items set credited_artist_id = p_artist, rights_attested_by = auth.uid(), rights_attested_at = now() where id = p_media;
end $$;

-- 4. Regions: county -> region -> sub-region -> continent -------------------------------------
create table if not exists public.regions (
  code text primary key, name text not null, level text not null check (level in ('county','region','subregion','continent')),
  parent_code text references public.regions(code), country text);
alter table public.regions enable row level security;
drop policy if exists regions_read on public.regions;
create policy regions_read on public.regions for select using (true);
drop policy if exists regions_admin on public.regions;
create policy regions_admin on public.regions for all using (public.zr_is_admin()) with check (public.zr_is_admin());

-- REVIEW: this grouping is a starting point you can edit. Western Kenya here = Vihiga, Kakamega, Bungoma, Busia;
-- Nyanza counties are a separate region so they can be shown next to Western later.
insert into public.regions (code, name, level, parent_code, country) values
  ('africa','Africa','continent',null,null),
  ('east_africa','East Africa','subregion','africa',null),
  ('ke','Kenya','region','east_africa','KE'),
  ('ke_western','Western Kenya','region','ke','KE'),
  ('ke_nyanza','Nyanza','region','ke','KE'),
  ('ke_nairobi','Nairobi','region','ke','KE'),
  ('ke_other','Rest of Kenya','region','ke','KE'),
  ('ug','Uganda','region','east_africa','UG'), ('tz','Tanzania','region','east_africa','TZ'),
  ('rw','Rwanda','region','east_africa','RW'), ('bi','Burundi','region','east_africa','BI'),
  ('ss','South Sudan','region','east_africa','SS'), ('et','Ethiopia','region','east_africa','ET'),
  ('so','Somalia','region','east_africa','SO')
on conflict (code) do nothing;
insert into public.regions (code, name, level, parent_code, country) values
  ('county:vihiga','Vihiga','county','ke_western','KE'), ('county:kakamega','Kakamega','county','ke_western','KE'),
  ('county:bungoma','Bungoma','county','ke_western','KE'), ('county:busia','Busia','county','ke_western','KE'),
  ('county:kisumu','Kisumu','county','ke_nyanza','KE'), ('county:siaya','Siaya','county','ke_nyanza','KE'),
  ('county:homa bay','Homa Bay','county','ke_nyanza','KE'), ('county:migori','Migori','county','ke_nyanza','KE'),
  ('county:kisii','Kisii','county','ke_nyanza','KE'), ('county:nyamira','Nyamira','county','ke_nyanza','KE'),
  ('county:nairobi','Nairobi','county','ke_nairobi','KE')
on conflict (code) do nothing;
insert into public.regions (code, name, level, parent_code, country) values
  ('county:mombasa','Mombasa','county','ke_other','KE'),
  ('county:kwale','Kwale','county','ke_other','KE'),
  ('county:kilifi','Kilifi','county','ke_other','KE'),
  ('county:tana river','Tana River','county','ke_other','KE'),
  ('county:lamu','Lamu','county','ke_other','KE'),
  ('county:taita-taveta','Taita-Taveta','county','ke_other','KE'),
  ('county:garissa','Garissa','county','ke_other','KE'),
  ('county:wajir','Wajir','county','ke_other','KE'),
  ('county:mandera','Mandera','county','ke_other','KE'),
  ('county:marsabit','Marsabit','county','ke_other','KE'),
  ('county:isiolo','Isiolo','county','ke_other','KE'),
  ('county:meru','Meru','county','ke_other','KE'),
  ('county:tharaka-nithi','Tharaka-Nithi','county','ke_other','KE'),
  ('county:embu','Embu','county','ke_other','KE'),
  ('county:kitui','Kitui','county','ke_other','KE'),
  ('county:machakos','Machakos','county','ke_other','KE'),
  ('county:makueni','Makueni','county','ke_other','KE'),
  ('county:nyandarua','Nyandarua','county','ke_other','KE'),
  ('county:nyeri','Nyeri','county','ke_other','KE'),
  ('county:kirinyaga','Kirinyaga','county','ke_other','KE'),
  ('county:murang''a','Murang''a','county','ke_other','KE'),
  ('county:kiambu','Kiambu','county','ke_other','KE'),
  ('county:turkana','Turkana','county','ke_other','KE'),
  ('county:west pokot','West Pokot','county','ke_other','KE'),
  ('county:samburu','Samburu','county','ke_other','KE'),
  ('county:trans nzoia','Trans Nzoia','county','ke_other','KE'),
  ('county:uasin gishu','Uasin Gishu','county','ke_other','KE'),
  ('county:elgeyo-marakwet','Elgeyo-Marakwet','county','ke_other','KE'),
  ('county:nandi','Nandi','county','ke_other','KE'),
  ('county:baringo','Baringo','county','ke_other','KE'),
  ('county:laikipia','Laikipia','county','ke_other','KE'),
  ('county:nakuru','Nakuru','county','ke_other','KE'),
  ('county:narok','Narok','county','ke_other','KE'),
  ('county:kajiado','Kajiado','county','ke_other','KE'),
  ('county:kericho','Kericho','county','ke_other','KE'),
  ('county:bomet','Bomet','county','ke_other','KE')
on conflict (code) do nothing;

-- Discovery: media for a region and everything inside it. Active items only.
create or replace function public.discover_media(p_region text, p_limit int default 30) returns setof public.media_items
language sql stable set search_path = '' as $$
  with recursive r(code) as (
    select code from public.regions where code = p_region
    union select c.code from public.regions c join r on c.parent_code = r.code)
  select m.* from public.media_items m
  where m.status = 'active' and (
      exists (select 1 from r where r.code = 'county:' || case when lower(trim(m.county)) = 'nairobi city' then 'nairobi' else lower(trim(m.county)) end)
   or exists (select 1 from r where r.code = lower(m.country)))
  order by m.plays desc, m.created_at desc limit least(greatest(p_limit,1), 100);
$$;

-- 5. Genres: factual starter list; county_origin left empty for you to confirm -----------------
-- REVIEW: names only, no invented descriptions.
insert into public.genres (id, name) values
  ('benga','Benga'), ('ohangla','Ohangla'), ('isukuti','Isukuti'), ('gengetone','Gengetone'), ('genge','Genge'),
  ('mugithi','Mugithi'), ('taarab','Taarab'), ('gospel','Gospel'), ('afrobeats','Afrobeats'), ('bongo','Bongo Flava'),
  ('hiphop','Hip hop'), ('rhumba','Rhumba'), ('amapiano','Amapiano')
on conflict (id) do nothing;

-- 6. Gifts go to the credited, verified artist only; share comes from settings -------------------
-- Durable gift receipts, one per sender and request; amounts are in coins.
create table if not exists public.zr_gift_receipts (
 sender_id uuid not null references public.profiles(id),
 request_id uuid not null,
 media_id uuid not null,
 gift_id text not null,
 recipient_id uuid not null references public.profiles(id),
 coins bigint not null check (coins > 0),
 artist_share bigint not null check (artist_share >= 0),
 platform_share bigint not null check (platform_share >= 0),
 created_at timestamptz not null default now(),
 primary key(sender_id, request_id),
 check (coins = artist_share + platform_share)
);
alter table public.zr_gift_receipts enable row level security;
revoke all on public.zr_gift_receipts from public, anon, authenticated;
drop function if exists public.send_gift(text,uuid);
create or replace function public.send_gift(p_gift text, p_media uuid, p_request uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); g public.gifts; m public.media_items; bal bigint; share bigint; pct int; prior public.zr_gift_receipts;
begin
  if uid is null then raise exception 'sign in required'; end if;
  if p_request is null then raise exception 'request ID required'; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zr-gift:' || uid::text || ':' || p_request::text, 0));
  select * into prior from public.zr_gift_receipts where sender_id = uid and request_id = p_request;
  if found then
    if prior.gift_id is distinct from p_gift or prior.media_id is distinct from p_media then raise exception 'request ID already used'; end if;
    return;
  end if;
  select * into g from public.gifts where id = p_gift and active;
  select * into m from public.media_items where id = p_media and status = 'active';
  if g.id is null or m.id is null or g.coins is null or g.coins <= 0 then raise exception 'gift or track not found'; end if;
  if m.credited_artist_id is null or not exists (select 1 from public.profiles where id = m.credited_artist_id and verified_artist) then
    raise exception 'this track has no verified artist yet'; end if;
  if m.credited_artist_id = uid then raise exception 'cannot gift your own track'; end if;
  select coalesce((select value::int from public.app_settings where key = 'artist_share_percent'), 70) into pct;
  pct := least(greatest(pct, 0), 100);
  select balance into bal from public.wallets where user_id = uid for update;
  if bal is null or bal < g.coins then raise exception 'not enough coins'; end if;
  share := (g.coins::bigint * pct) / 100;
  insert into public.zr_gift_receipts(sender_id,request_id,media_id,gift_id,recipient_id,coins,artist_share,platform_share)
  values(uid,p_request,m.id,g.id,m.credited_artist_id,g.coins,share,g.coins-share);
  update public.wallets set balance = balance - g.coins, updated_at = now() where user_id = uid;
  insert into public.coin_ledger (user_id,bucket,delta,kind,meta) values (uid,'balance',-g.coins,'gift_sent',jsonb_build_object('gift',g.id,'media',m.id));
  insert into public.wallets (user_id,earned) values (m.credited_artist_id,share)
    on conflict (user_id) do update set earned = public.wallets.earned + share, updated_at = now();
  if share > 0 then
    insert into public.coin_ledger (user_id,bucket,delta,kind,meta) values (m.credited_artist_id,'earned',share,'gift_received',jsonb_build_object('gift',g.id,'media',m.id,'from',uid));
  end if;
  insert into public.gift_transactions (sender_id,recipient_id,media_id,gift_id,coins,artist_share) values (uid,m.credited_artist_id,m.id,g.id,g.coins,share);
end $$;

-- 7. Plays: ignore the artist's own plays and cap per session per day ---------------------------
create or replace function public.record_play(p_media uuid, p_session text) returns void
language plpgsql security definer set search_path = '' as $$
declare cap int;
begin
  if p_session is null or length(p_session) < 8 or length(p_session) > 64 then return; end if;
  if not exists (select 1 from public.media_items where id = p_media and status = 'active') then return; end if;
  if auth.uid() is not null and exists (select 1 from public.media_items where id = p_media and (credited_artist_id = auth.uid() or added_by = auth.uid())) then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('zr-play:' || p_session, 0));
  if exists (select 1 from public.play_events where media_id = p_media and session_key = p_session and created_at > now() - interval '30 minutes') then return; end if;
  select coalesce((select value::int from public.app_settings where key = 'max_plays_per_session_per_day'), 200) into cap;
  if (select count(*) from public.play_events where session_key = p_session and created_at > now() - interval '24 hours') >= cap then return; end if;
  insert into public.play_events (media_id, user_id, session_key) values (p_media, auth.uid(), p_session);
  update public.media_items set plays = plays + 1 where id = p_media;
end $$;

-- 8. Artist stats now follow the credited artist, not the uploader ------------------------------
create or replace function public.artist_stats() returns json
language sql stable security definer set search_path = '' as $$
  select json_build_object(
    'tracks', (select count(*) from public.media_items where credited_artist_id = auth.uid()),
    'plays', coalesce((select sum(plays) from public.media_items where credited_artist_id = auth.uid()), 0),
    'gifts', (select count(*) from public.gift_transactions where recipient_id = auth.uid()),
    'balance', coalesce((select balance from public.wallets where user_id = auth.uid()), 0),
    'earned', coalesce((select earned from public.wallets where user_id = auth.uid()), 0),
    'top', coalesce((select json_agg(t) from (select title, plays from public.media_items where credited_artist_id = auth.uid() order by plays desc limit 5) t), '[]'::json));
$$;

-- Explicit RPC access; trigger helpers are not client RPCs.
revoke execute on function public.zr_guard_profile(), public.zr_guard_media(), public.zr_media_defaults() from public, anon, authenticated;
revoke execute on function public.set_artist_verified(uuid,boolean), public.assign_media_artist(uuid,uuid), public.send_gift(text,uuid,uuid), public.artist_stats() from public, anon;
grant execute on function public.set_artist_verified(uuid,boolean), public.assign_media_artist(uuid,uuid), public.send_gift(text,uuid,uuid), public.artist_stats() to authenticated;
