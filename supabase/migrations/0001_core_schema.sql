-- Fitness Quest — 0001 core schema
-- Tables: profiles, friendships, workouts, workout_blocks, workout_steps,
-- sessions, session_participants, session_events, xp_ledger, badges,
-- user_badges, streaks, challenges.
-- RLS policies live in 0002, trusted functions in 0003, views in 0004.

create extension if not exists pgcrypto;

-- ───────────────────────────── enums ─────────────────────────────
create type public.user_role        as enum ('trainer', 'athlete');
create type public.profile_visibility as enum ('public', 'friends', 'private');
create type public.workout_status   as enum ('draft', 'published', 'archived');
create type public.block_kind       as enum ('warmup', 'skill', 'main', 'finisher', 'cooldown');
create type public.step_type        as enum ('time', 'reps', 'hold', 'rest');
create type public.intensity        as enum ('easy', 'medium', 'hard');
create type public.session_mode     as enum ('class', 'solo');
create type public.session_status   as enum ('lobby', 'live', 'paused', 'ended');
create type public.power_up         as enum ('extra_rest', 'double_xp', 'team_boost');
create type public.session_event_type as enum
  ('join', 'start', 'step_complete', 'skip_step', 'skip_block', 'pause', 'resume', 'rep_count', 'power_up', 'end');
create type public.xp_reason        as enum ('step', 'block_bonus', 'streak_bonus', 'power_up');

-- ───────────────────────────── profiles ─────────────────────────────
-- One row per auth user (including anonymous guests). Contains NO body metrics:
-- the app never collects weight / heart rate / health data.
create table public.profiles (
  id                     uuid primary key references auth.users (id) on delete cascade,
  role                   public.user_role not null default 'athlete',
  display_name           text not null check (char_length(display_name) between 2 and 24),
  real_name              text check (real_name is null or char_length(real_name) <= 80),
  show_real_name         boolean not null default false,          -- opt-in
  avatar_hue             smallint not null default (floor(random() * 360))::smallint,
  visibility             public.profile_visibility not null default 'public',
  on_leaderboard         boolean not null default true,
  locale                 text not null default 'en' check (locale in ('en', 'ar')),
  is_guest               boolean not null default false,
  readiness_confirmed_at timestamptz,
  created_at             timestamptz not null default now()
);

create table public.friendships (
  user_id    uuid not null references public.profiles (id) on delete cascade,
  friend_id  uuid not null references public.profiles (id) on delete cascade,
  accepted   boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

-- ───────────────────────────── workouts ─────────────────────────────
create table public.workouts (
  id             uuid primary key default gen_random_uuid(),
  owner_id       uuid not null references public.profiles (id) on delete cascade,
  title          text not null check (char_length(title) between 1 and 80),
  description    text not null default '',
  target_seconds integer not null default 3000 check (target_seconds between 300 and 7200),
  status         public.workout_status not null default 'draft',
  published_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index workouts_owner_idx on public.workouts (owner_id, status);

create table public.workout_blocks (
  id                          uuid primary key default gen_random_uuid(),
  workout_id                  uuid not null references public.workouts (id) on delete cascade,
  position                    smallint not null,
  kind                        public.block_kind not null,
  title                       text not null,
  game_framing                text not null default '',
  rounds                      smallint not null default 1 check (rounds between 1 and 20),
  rest_between_steps_seconds  smallint not null default 0 check (rest_between_steps_seconds between 0 and 300),
  unique (workout_id, position) deferrable initially deferred
);

create table public.workout_steps (
  id                     uuid primary key default gen_random_uuid(),
  block_id               uuid not null references public.workout_blocks (id) on delete cascade,
  position               smallint not null,
  name                   text not null check (char_length(name) between 1 and 60),
  media_url              text,             -- optional demo video / GIF
  emoji                  text,             -- fallback visual
  type                   public.step_type not null default 'time',
  duration_seconds       smallint not null default 40 check (duration_seconds between 5 and 900),
  target_reps            smallint check (target_reps is null or target_reps between 1 and 500),
  intensity              public.intensity not null default 'medium',
  is_high_impact         boolean not null default false,
  coaching_cue           text not null default '',
  safety_note            text not null default '',
  low_impact_alternative text,
  equipment              text[] not null default '{}',
  game_rule              text,
  unique (block_id, position) deferrable initially deferred,
  -- §9: every high-impact step must ship with a low-impact alternative
  constraint high_impact_needs_alternative
    check (not is_high_impact or coalesce(char_length(low_impact_alternative), 0) > 0),
  constraint reps_need_target
    check (type <> 'reps' or target_reps is not null)
);

-- ───────────────────────────── live sessions ─────────────────────────────
-- A session is one run of a published workout. `timeline` is a frozen,
-- flattened copy of the workout at open time (so later edits cannot change a
-- running class or retroactively change XP).
--
-- Server clock model: position_ms = clock_offset_ms
--                                 + (clock_running ? now() - clock_anchor_at : 0)
-- Pause  → clock_offset_ms := position, clock_running := false
-- Resume → clock_anchor_at := now(),   clock_running := true
-- Skip   → clock_offset_ms := start of next step, clock_anchor_at := now()
create table public.sessions (
  id               uuid primary key default gen_random_uuid(),
  -- set null: deleting a trainer must not erase athletes' history (timeline is frozen anyway)
  workout_id       uuid references public.workouts (id) on delete set null,
  host_id          uuid references public.profiles (id) on delete set null,
  mode             public.session_mode not null default 'class',
  join_code        char(6),
  status           public.session_status not null default 'lobby',
  timeline         jsonb not null,
  total_ms         integer not null,
  clock_anchor_at  timestamptz,
  clock_offset_ms  integer not null default 0,
  clock_running    boolean not null default false,
  started_at       timestamptz,
  ended_at         timestamptz,
  created_at       timestamptz not null default now(),
  check (join_code is null or join_code ~ '^[0-9]{6}$')
);
-- Codes only need to be unique among sessions that are still joinable.
create unique index sessions_active_code_idx
  on public.sessions (join_code) where status <> 'ended' and join_code is not null;

create table public.session_participants (
  session_id      uuid not null references public.sessions (id) on delete cascade,
  user_id         uuid not null references public.profiles (id) on delete cascade,
  joined_at       timestamptz not null default now(),
  joined_offset_ms integer not null default 0,   -- server position when they joined (late joiners)
  finished_at     timestamptz,
  completed_pct   numeric(5, 2),
  effort_rating   smallint check (effort_rating between 1 and 5),
  power_up        public.power_up,
  power_up_block  smallint,
  xp_awarded      integer,
  verified        boolean,
  flags           text[] not null default '{}',
  primary key (session_id, user_id)
);
create index session_participants_user_idx on public.session_participants (user_id, finished_at);

create table public.session_events (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references public.sessions (id) on delete cascade,
  user_id     uuid references public.profiles (id) on delete cascade,
  type        public.session_event_type not null,
  step_index  smallint,
  payload     jsonb not null default '{}',
  server_ts   timestamptz not null default now()      -- never client time
);
create index session_events_session_idx on public.session_events (session_id, user_id, server_ts);

-- ───────────────────────────── scoring ─────────────────────────────
create table public.xp_ledger (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  session_id  uuid references public.sessions (id) on delete set null,
  amount      integer not null check (amount >= 0),
  reason      public.xp_reason not null,
  detail      jsonb not null default '{}',
  verified    boolean not null default true,
  created_at  timestamptz not null default now()
);
create index xp_ledger_user_time_idx on public.xp_ledger (user_id, created_at);

create table public.badges (
  code      text primary key,          -- first_session, streak_3, streak_7, full_50, boss_slayer, consistent
  icon      text not null,
  sort      smallint not null default 0
);

create table public.user_badges (
  user_id     uuid not null references public.profiles (id) on delete cascade,
  badge_code  text not null references public.badges (code),
  session_id  uuid references public.sessions (id) on delete set null,
  awarded_at  timestamptz not null default now(),
  primary key (user_id, badge_code)
);

-- Streak with weekly repair token: one missed day per ISO week is forgiven.
create table public.streaks (
  user_id            uuid primary key references public.profiles (id) on delete cascade,
  current_days       integer not null default 0,
  longest_days       integer not null default 0,
  last_active_date   date,
  repair_used_week   date                -- Monday of the ISO week the token was spent
);

-- Weekly challenge ("league" layer). One auto-generated goal per ISO week.
create table public.challenges (
  id          uuid primary key default gen_random_uuid(),
  week_start  date not null unique,      -- Monday (UTC)
  kind        text not null check (kind in ('sessions', 'xp', 'minutes')),
  target      integer not null check (target > 0),
  created_at  timestamptz not null default now()
);

-- Keep workouts.updated_at honest.
create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;
create trigger workouts_touch before update on public.workouts
  for each row execute function public.touch_updated_at();
