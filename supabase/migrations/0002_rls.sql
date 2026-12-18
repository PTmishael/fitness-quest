-- Fitness Quest — 0002 Row Level Security
-- Principles:
--   * a trainer can only edit their own workouts
--   * participants can read the session they joined (and its frozen timeline)
--   * xp_ledger, user_badges, streaks are written ONLY by security-definer
--     functions in 0003 (no insert/update/delete grants to API roles)
--   * other users' profiles are never readable directly — the public
--     leaderboard views in 0004 expose a safe subset of columns.

alter table public.profiles             enable row level security;
alter table public.friendships          enable row level security;
alter table public.workouts             enable row level security;
alter table public.workout_blocks       enable row level security;
alter table public.workout_steps        enable row level security;
alter table public.sessions             enable row level security;
alter table public.session_participants enable row level security;
alter table public.session_events       enable row level security;
alter table public.xp_ledger            enable row level security;
alter table public.badges               enable row level security;
alter table public.user_badges          enable row level security;
alter table public.streaks              enable row level security;
alter table public.challenges           enable row level security;

-- ── helpers ────────────────────────────────────────────────────────
create or replace function public.is_session_member(p_session uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sessions s
    where s.id = p_session
      and (s.host_id = auth.uid()
           or exists (select 1 from session_participants sp
                      where sp.session_id = s.id and sp.user_id = auth.uid()))
  );
$$;

create or replace function public.owns_workout(p_workout uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from workouts w where w.id = p_workout and w.owner_id = auth.uid());
$$;

-- ── profiles: own row only ─────────────────────────────────────────
create policy profiles_select_own on public.profiles for select using (id = auth.uid());
create policy profiles_update_own on public.profiles for update using (id = auth.uid())
  with check (id = auth.uid());
-- Rows are created by the on_auth_user_created trigger (0003), never by clients.
-- Column-level grants: role / is_guest / id can't be changed through the API.
revoke insert, update, delete on public.profiles from authenticated, anon;
grant update (display_name, real_name, show_real_name, avatar_hue, visibility,
              on_leaderboard, locale, readiness_confirmed_at)
  on public.profiles to authenticated;
-- Deleting the auth user cascades everything (see delete_my_account()).

-- ── friendships ────────────────────────────────────────────────────
create policy friendships_rw on public.friendships for all
  using (user_id = auth.uid() or friend_id = auth.uid())
  with check (user_id = auth.uid());

-- ── workouts / blocks / steps ──────────────────────────────────────
create policy workouts_owner_all on public.workouts for all
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- Published workouts are readable (needed for solo play and session open).
create policy workouts_read_published on public.workouts for select
  using (status = 'published');

create policy blocks_owner_all on public.workout_blocks for all
  using (public.owns_workout(workout_id)) with check (public.owns_workout(workout_id));
create policy blocks_read_published on public.workout_blocks for select
  using (exists (select 1 from workouts w where w.id = workout_id and w.status = 'published'));

create policy steps_owner_all on public.workout_steps for all
  using (exists (select 1 from workout_blocks b where b.id = block_id and public.owns_workout(b.workout_id)))
  with check (exists (select 1 from workout_blocks b where b.id = block_id and public.owns_workout(b.workout_id)));
create policy steps_read_published on public.workout_steps for select
  using (exists (select 1 from workout_blocks b join workouts w on w.id = b.workout_id
                 where b.id = block_id and w.status = 'published'));

-- ── sessions ───────────────────────────────────────────────────────
-- Members read. ALL writes go through security-definer functions in 0003
-- (open_session, control_session) so the join code, frozen timeline and the
-- authoritative clock are only ever produced by the server.
create policy sessions_member_read on public.sessions for select using (public.is_session_member(id));
revoke insert, update, delete on public.sessions from authenticated, anon;

-- ── participants ───────────────────────────────────────────────────
-- Everyone in a session sees who joined (display name via the safe view);
-- you can only update your own effort rating. Joining goes through join_session().
create policy participants_member_read on public.session_participants for select
  using (public.is_session_member(session_id));
create policy participants_rate_own on public.session_participants for update
  using (user_id = auth.uid()) with check (user_id = auth.uid());
revoke insert, update, delete on public.session_participants from authenticated, anon;
grant update (effort_rating) on public.session_participants to authenticated;

-- ── events: members insert their own, server timestamps them ───────
create policy events_member_read on public.session_events for select
  using (public.is_session_member(session_id));
create policy events_insert_own on public.session_events for insert
  with check (user_id = auth.uid() and public.is_session_member(session_id)
              and type in ('step_complete', 'skip_step', 'skip_block', 'rep_count'));
revoke update, delete on public.session_events from authenticated, anon;

-- ── xp_ledger: read own rows, NEVER write from the client ──────────
create policy xp_read_own on public.xp_ledger for select using (user_id = auth.uid());
revoke insert, update, delete on public.xp_ledger from authenticated, anon;

-- ── badges / streaks / challenges ──────────────────────────────────
create policy badges_read_all on public.badges for select using (true);
create policy user_badges_read_own on public.user_badges for select using (user_id = auth.uid());
revoke insert, update, delete on public.user_badges from authenticated, anon;
create policy streaks_read_own on public.streaks for select using (user_id = auth.uid());
revoke insert, update, delete on public.streaks from authenticated, anon;
create policy challenges_read_all on public.challenges for select using (true);
revoke insert, update, delete on public.challenges from authenticated, anon;
