-- CalorieKaki initial Supabase/Postgres schema
-- ============================================================================
-- Includes:
--   * pg_trgm fuzzy search for Singapore foods
--   * strict Row Level Security on every table
--   * RPC increment_ai_scan_quota (3 lifetime trial scans / 10 per day Pro)
--   * RPC search_sg_foods (trigram-ranked food search)
--   * auth.users -> profiles auto-provisioning trigger
-- ============================================================================

set search_path = public, extensions;

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------------
-- profiles
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  tier text not null default 'byok_free'
    check (tier in ('byok_free', 'paid_pro')),
  daily_scan_limit integer not null default 10
    check (daily_scan_limit > 0),
  trial_scans_used integer not null default 0
    check (trial_scans_used >= 0),
  goals_json jsonb,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

revoke all on table public.profiles from anon, authenticated;
grant select on table public.profiles to authenticated;
-- Users may only edit their own goals; tier / scan counters are server-managed.
grant update (goals_json) on table public.profiles to authenticated;
grant all on table public.profiles to service_role;

create policy "profiles_select_own"
  on public.profiles for select
  to authenticated
  using ((select auth.uid()) = id);

create policy "profiles_update_own"
  on public.profiles for update
  to authenticated
  using ((select auth.uid()) = id)
  with check ((select auth.uid()) = id);

-- ---------------------------------------------------------------------------
-- api_tokens (external AI agents calling MCP / REST)
-- ---------------------------------------------------------------------------
create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  label text not null default 'API token',
  token_hash text not null unique,
  scopes text[] not null default array['mcp']::text[],
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);

create index idx_api_tokens_user_id on public.api_tokens (user_id);

alter table public.api_tokens enable row level security;

revoke all on table public.api_tokens from anon, authenticated;
grant select, insert, update, delete on table public.api_tokens to authenticated;
grant all on table public.api_tokens to service_role;

create policy "api_tokens_select_own"
  on public.api_tokens for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "api_tokens_insert_own"
  on public.api_tokens for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "api_tokens_update_own"
  on public.api_tokens for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "api_tokens_delete_own"
  on public.api_tokens for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- sg_foods (public reference database; read-only for clients)
-- ---------------------------------------------------------------------------
create table public.sg_foods (
  id text primary key,
  name text not null,
  aliases text[] not null default '{}',
  category text not null default 'general',
  serving_desc text not null default '',
  serving_grams numeric(10, 2) not null default 100
    check (serving_grams >= 0),
  calories numeric(10, 2) not null default 0
    check (calories >= 0),
  protein_g numeric(10, 2) not null default 0
    check (protein_g >= 0),
  carbs_g numeric(10, 2) not null default 0
    check (carbs_g >= 0),
  fat_g numeric(10, 2) not null default 0
    check (fat_g >= 0),
  fiber_g numeric(10, 2),
  sodium_mg numeric(10, 2),
  sugar_g numeric(10, 2),
  source text not null default 'hpb_sg_foodid',
  chain_name text,
  source_url text
);

-- Fast fuzzy Singapore food search (trigram GIN index on name).
create index idx_sg_foods_name_trgm
  on public.sg_foods using gin (name gin_trgm_ops);
create index idx_sg_foods_aliases_gin
  on public.sg_foods using gin (aliases);
create index idx_sg_foods_chain_name
  on public.sg_foods (lower(chain_name));

alter table public.sg_foods enable row level security;

revoke all on table public.sg_foods from anon, authenticated;
grant select on table public.sg_foods to anon, authenticated;
grant all on table public.sg_foods to service_role;

create policy "sg_foods_read_public"
  on public.sg_foods for select
  to anon, authenticated
  using (true);

-- ---------------------------------------------------------------------------
-- meals
-- ---------------------------------------------------------------------------
create table public.meals (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  logged_at timestamptz not null default now(),
  date_key text not null check (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  meal_type text not null
    check (meal_type in ('breakfast', 'lunch', 'dinner', 'snack')),
  title text not null,
  photo_url text,
  notes text,
  total_calories numeric(10, 2) not null default 0
    check (total_calories >= 0),
  total_protein_g numeric(10, 2) not null default 0
    check (total_protein_g >= 0),
  total_carbs_g numeric(10, 2) not null default 0
    check (total_carbs_g >= 0),
  total_fat_g numeric(10, 2) not null default 0
    check (total_fat_g >= 0),
  uncertainty_pct numeric(6, 2) not null default 0
    check (uncertainty_pct >= 0 and uncertainty_pct <= 100),
  ai_provider text not null default 'local_heuristic',
  ai_model text not null default '',
  items_json jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index idx_meals_user_date
  on public.meals (user_id, date_key, logged_at);
create index idx_meals_user_logged_at
  on public.meals (user_id, logged_at desc);

alter table public.meals enable row level security;

revoke all on table public.meals from anon, authenticated;
grant select, insert, update, delete on table public.meals to authenticated;
grant all on table public.meals to service_role;

create policy "meals_select_own"
  on public.meals for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "meals_insert_own"
  on public.meals for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "meals_update_own"
  on public.meals for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "meals_delete_own"
  on public.meals for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- habits
-- ---------------------------------------------------------------------------
create table public.habits (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null,
  icon text not null default '✅',
  target_count integer not null default 1
    check (target_count > 0),
  unit text not null default 'times',
  color text not null default '#E85D2A',
  sort_order integer not null default 0,
  archived boolean not null default false
);

create index idx_habits_user_sort
  on public.habits (user_id, sort_order);

alter table public.habits enable row level security;

revoke all on table public.habits from anon, authenticated;
grant select, insert, update, delete on table public.habits to authenticated;
grant all on table public.habits to service_role;

create policy "habits_select_own"
  on public.habits for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "habits_insert_own"
  on public.habits for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "habits_update_own"
  on public.habits for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "habits_delete_own"
  on public.habits for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- habit_logs
-- ---------------------------------------------------------------------------
create table public.habit_logs (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  habit_id text not null references public.habits (id) on delete cascade,
  date_key text not null check (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  count integer not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  unique (user_id, habit_id, date_key)
);

create index idx_habit_logs_user_date
  on public.habit_logs (user_id, date_key);

alter table public.habit_logs enable row level security;

revoke all on table public.habit_logs from anon, authenticated;
grant select, insert, update, delete on table public.habit_logs to authenticated;
grant all on table public.habit_logs to service_role;

create policy "habit_logs_select_own"
  on public.habit_logs for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "habit_logs_insert_own"
  on public.habit_logs for insert
  to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.habits h
      where h.id = habit_logs.habit_id
        and h.user_id = (select auth.uid())
    )
  );

create policy "habit_logs_update_own"
  on public.habit_logs for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1
      from public.habits h
      where h.id = habit_logs.habit_id
        and h.user_id = (select auth.uid())
    )
  );

create policy "habit_logs_delete_own"
  on public.habit_logs for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- workouts (v1.1-ready stub)
-- ---------------------------------------------------------------------------
create table public.workouts (
  id text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  logged_at timestamptz not null default now(),
  date_key text not null check (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  title text not null,
  activity_type text not null default 'other'
    check (activity_type in ('run', 'gym', 'walk', 'cycle', 'other')),
  duration_min integer not null default 0
    check (duration_min >= 0),
  calories_burned numeric(10, 2) not null default 0
    check (calories_burned >= 0),
  photo_url text,
  exercises_json jsonb
);

create index idx_workouts_user_date
  on public.workouts (user_id, date_key, logged_at);

alter table public.workouts enable row level security;

revoke all on table public.workouts from anon, authenticated;
grant select, insert, update, delete on table public.workouts to authenticated;
grant all on table public.workouts to service_role;

create policy "workouts_select_own"
  on public.workouts for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "workouts_insert_own"
  on public.workouts for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "workouts_update_own"
  on public.workouts for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "workouts_delete_own"
  on public.workouts for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- daily_ai_usage
-- ---------------------------------------------------------------------------
create table public.daily_ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  date_key text not null check (date_key ~ '^\d{4}-\d{2}-\d{2}$'),
  scans_used integer not null default 0 check (scans_used >= 0),
  primary key (user_id, date_key)
);

create index idx_daily_ai_usage_date on public.daily_ai_usage (date_key);

alter table public.daily_ai_usage enable row level security;

-- Users can read their own usage only; writes go through the SECURITY DEFINER
-- quota RPC (or the service role from Edge Functions).
revoke all on table public.daily_ai_usage from anon, authenticated;
grant select on table public.daily_ai_usage to authenticated;
grant all on table public.daily_ai_usage to service_role;

create policy "daily_ai_usage_select_own"
  on public.daily_ai_usage for select
  to authenticated
  using ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Auto-provision a profile for each new auth user
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  insert into public.profiles (id)
  values (new.id)
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Backfill profiles for users that already existed before this migration.
insert into public.profiles (id)
select u.id from auth.users u
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- RPC: increment_ai_scan_quota
--   * byok_free: 3 lifetime trial scans ("trial_scans_used" counter)
--   * paid_pro : 10 scans per Singapore day (daily_scan_limit capped at 10)
-- Returns jsonb describing whether the scan was allowed plus remaining quota.
-- The profile row is locked FOR UPDATE so concurrent requests are serialised.
-- ---------------------------------------------------------------------------
create or replace function public.increment_ai_scan_quota(
  p_user_id uuid,
  p_date_key text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_tier text;
  v_trial_used integer;
  v_trial_after integer;
  v_daily_limit integer;
  v_limit integer;
  v_scans_used integer;
  v_date_key text;
begin
  if p_user_id is null then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'missing_user_id',
      'limit', 0,
      'scansUsed', 0
    );
  end if;

  v_date_key := coalesce(
    nullif(trim(p_date_key), ''),
    to_char(now() at time zone 'Asia/Singapore', 'YYYY-MM-DD')
  );
  if v_date_key !~ '^\d{4}-\d{2}-\d{2}$' then
    v_date_key := to_char(now() at time zone 'Asia/Singapore', 'YYYY-MM-DD');
  end if;

  -- Ensure the profile exists, then lock it for the duration of the txn.
  insert into public.profiles (id)
  values (p_user_id)
  on conflict (id) do nothing;

  select p.tier, p.trial_scans_used, p.daily_scan_limit
    into v_tier, v_trial_used, v_daily_limit
  from public.profiles p
  where p.id = p_user_id
  for update;

  if v_tier = 'paid_pro' then
    v_limit := least(greatest(coalesce(v_daily_limit, 10), 1), 10);
  else
    v_tier := 'byok_free';
    v_limit := 3;
  end if;

  -- Free tier: only 3 lifetime trial scans.
  if v_tier = 'byok_free' and v_trial_used >= 3 then
    select u.scans_used
      into v_scans_used
    from public.daily_ai_usage u
    where u.user_id = p_user_id and u.date_key = v_date_key;

    return jsonb_build_object(
      'allowed', false,
      'reason', 'trial_exhausted',
      'tier', v_tier,
      'limit', 3,
      'scansUsed', coalesce(v_scans_used, 0),
      'dailyScansRemaining', 0,
      'trialScansUsed', v_trial_used,
      'trialScansRemaining', 0
    );
  end if;

  -- Atomically increment today's counter only while under the limit.
  insert into public.daily_ai_usage (user_id, date_key, scans_used)
  values (p_user_id, v_date_key, 1)
  on conflict (user_id, date_key) do update
    set scans_used = public.daily_ai_usage.scans_used + 1
    where public.daily_ai_usage.scans_used < v_limit
  returning scans_used into v_scans_used;

  if v_scans_used is null then
    select u.scans_used
      into v_scans_used
    from public.daily_ai_usage u
    where u.user_id = p_user_id and u.date_key = v_date_key;

    return jsonb_build_object(
      'allowed', false,
      'reason', 'daily_limit_reached',
      'tier', v_tier,
      'limit', v_limit,
      'scansUsed', coalesce(v_scans_used, v_limit),
      'dailyScansRemaining', 0,
      'trialScansUsed', v_trial_used,
      'trialScansRemaining', greatest(0, 3 - v_trial_used)
    );
  end if;

  if v_tier = 'byok_free' then
    update public.profiles
      set trial_scans_used = trial_scans_used + 1
      where id = p_user_id
      returning trial_scans_used into v_trial_after;
  else
    v_trial_after := v_trial_used;
  end if;

  return jsonb_build_object(
    'allowed', true,
    'reason', 'ok',
    'tier', v_tier,
    'limit', v_limit,
    'scansUsed', v_scans_used,
    'dailyScansRemaining', greatest(0, v_limit - v_scans_used),
    'trialScansUsed', v_trial_after,
    'trialScansRemaining',
      case
        when v_tier = 'byok_free' then greatest(0, 3 - v_trial_after)
        else 0
      end
  );
end;
$$;

revoke all on function public.increment_ai_scan_quota(uuid, text)
  from public, anon, authenticated;
grant execute on function public.increment_ai_scan_quota(uuid, text)
  to service_role;

-- ---------------------------------------------------------------------------
-- RPC: search_sg_foods (fuzzy trigram + substring ranked search)
-- ---------------------------------------------------------------------------
create or replace function public.search_sg_foods(
  p_query text,
  p_chain text default null,
  p_limit integer default 10
)
returns setof public.sg_foods
language sql
stable
security invoker
set search_path = public, extensions
as $$
  select f.*
  from public.sg_foods f
  where (
      coalesce(trim(p_query), '') = ''
      or f.name ilike '%' || trim(p_query) || '%'
      or exists (
        select 1
        from unnest(f.aliases) as a(alias)
        where a.alias ilike '%' || trim(p_query) || '%'
      )
      or similarity(f.name, trim(p_query)) >= 0.25
      or word_similarity(trim(p_query), f.name) >= 0.5
    )
    and (
      p_chain is null
      or trim(p_chain) = ''
      or lower(coalesce(f.chain_name, '')) = lower(trim(p_chain))
    )
  order by
    case
      when coalesce(trim(p_query), '') = '' then 0
      else greatest(
        similarity(f.name, trim(p_query)),
        word_similarity(trim(p_query), f.name)
      )
    end desc,
    case
      when coalesce(trim(p_query), '') <> ''
        and f.name ilike trim(p_query) || '%' then 0
      else 1
    end asc,
    f.name asc
  limit greatest(1, least(coalesce(p_limit, 10), 50));
$$;

revoke all on function public.search_sg_foods(text, text, integer)
  from public, anon, authenticated;
grant execute on function public.search_sg_foods(text, text, integer)
  to anon, authenticated, service_role;
