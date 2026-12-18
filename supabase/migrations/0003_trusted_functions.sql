-- Fitness Quest — 0003 trusted (security definer) functions
-- These are the ONLY code paths that write sessions, participants, xp_ledger,
-- streaks and user_badges. The TypeScript demo-mode store (src/lib/server/)
-- mirrors this logic 1:1; keep them in step (see src/lib/scoring.ts constants).

-- ───────────────────── profile bootstrap ─────────────────────
-- Profile row is created when an auth user is created. Guests use Supabase
-- anonymous sign-in. Role comes from sign-up metadata (prototype: anyone may
-- register as a coach — see DECISIONS.md D-07).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_name text := coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
                          'Athlete ' || upper(substr(replace(new.id::text, '-', ''), 1, 4)));
begin
  insert into profiles (id, role, display_name, is_guest, locale)
  values (new.id,
          case when new.raw_user_meta_data ->> 'role' = 'trainer' then 'trainer'::user_role else 'athlete' end,
          left(v_name, 24),
          coalesce(new.is_anonymous, false),
          coalesce(nullif(new.raw_user_meta_data ->> 'locale', ''), 'en'));
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ───────────────────── timeline builder ─────────────────────
-- Flattens blocks × rounds × steps (+ inserted rests) into a frozen array.
-- Mirrors buildTimeline() in src/lib/timeline.ts.
create or replace function public.build_timeline(p_workout uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  b record; st record;
  v_items jsonb := '[]'::jsonb;
  v_idx int := 0; v_start bigint := 0; v_round int; v_n int; v_k int;
begin
  for b in select * from workout_blocks where workout_id = p_workout order by position loop
    select count(*) into v_n from workout_steps where block_id = b.id;
    for v_round in 1 .. b.rounds loop
      v_k := 0;
      for st in select * from workout_steps where block_id = b.id order by position loop
        v_k := v_k + 1;
        v_items := v_items || jsonb_build_object(
          'index', v_idx, 'blockIndex', b.position, 'blockKind', b.kind, 'blockTitle', b.title,
          'framing', b.game_framing, 'round', v_round, 'rounds', b.rounds, 'stepId', st.id,
          'name', st.name, 'emoji', st.emoji, 'mediaUrl', st.media_url, 'type', st.type,
          'durationS', st.duration_seconds, 'targetReps', st.target_reps, 'intensity', st.intensity,
          'highImpact', st.is_high_impact, 'cue', st.coaching_cue, 'safety', st.safety_note,
          'alt', st.low_impact_alternative, 'equipment', to_jsonb(st.equipment),
          'gameRule', st.game_rule, 'startMs', v_start);
        v_idx := v_idx + 1; v_start := v_start + st.duration_seconds * 1000;
        -- inter-step rest: between steps, not after the very last step of the block
        if b.rest_between_steps_seconds > 0 and not (v_round = b.rounds and v_k = v_n) then
          v_items := v_items || jsonb_build_object(
            'index', v_idx, 'blockIndex', b.position, 'blockKind', b.kind, 'blockTitle', b.title,
            'framing', b.game_framing, 'round', v_round, 'rounds', b.rounds, 'stepId', null,
            'name', 'Rest', 'emoji', null, 'mediaUrl', null, 'type', 'rest',
            'durationS', b.rest_between_steps_seconds, 'targetReps', null, 'intensity', 'easy',
            'highImpact', false, 'cue', '', 'safety', '', 'alt', null, 'equipment', '[]'::jsonb,
            'gameRule', null, 'startMs', v_start, 'autoRest', true);
          v_idx := v_idx + 1; v_start := v_start + b.rest_between_steps_seconds * 1000;
        end if;
      end loop;
    end loop;
  end loop;
  return v_items;
end $$;

-- ───────────────────── server clock ─────────────────────
create or replace function public.session_position_ms(s public.sessions)
returns integer language sql stable as $$
  select least(s.total_ms,
    s.clock_offset_ms + case when s.clock_running and s.clock_anchor_at is not null
      then (extract(epoch from (now() - s.clock_anchor_at)) * 1000)::int else 0 end);
$$;

create or replace function public.timeline_index_at(p_timeline jsonb, p_pos integer)
returns integer language sql immutable as $$
  select coalesce(max((e ->> 'index')::int), 0)
  from jsonb_array_elements(p_timeline) e where (e ->> 'startMs')::int <= p_pos;
$$;

-- State snapshot clients render from (plus server_now for skew correction).
create or replace function public.session_state(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s sessions;
begin
  if not is_session_member(p_session) then raise exception 'not a member' using errcode = '42501'; end if;
  select * into s from sessions where id = p_session;
  return jsonb_build_object('id', s.id, 'status', s.status, 'joinCode', s.join_code, 'mode', s.mode,
    'positionMs', session_position_ms(s), 'running', s.clock_running, 'totalMs', s.total_ms,
    'serverNow', (extract(epoch from now()) * 1000)::bigint,
    'participants', (select count(*) from session_participants where session_id = s.id));
end $$;

-- Pre-join lookup for the code keypad (callable before joining, returns status only).
create or replace function public.peek_session(p_code text)
returns session_status language sql stable security definer set search_path = public as $$
  select status from sessions where join_code = p_code
   order by (status = 'ended'), created_at desc limit 1;
$$;

-- ───────────────────── open / join ─────────────────────
create or replace function public.open_session(p_workout uuid, p_mode session_mode default 'class')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_w workouts; v_tl jsonb; v_total int; v_code char(6); v_id uuid; v_try int := 0;
begin
  select * into v_w from workouts where id = p_workout;
  if v_w.id is null or v_w.status <> 'published' then
    raise exception 'workout must be published' using errcode = '22023';
  end if;
  if p_mode = 'class' and v_w.owner_id <> auth.uid() then
    raise exception 'only the owner can open a class' using errcode = '42501';
  end if;
  v_tl := build_timeline(p_workout);
  select coalesce(max((e ->> 'startMs')::int + (e ->> 'durationS')::int * 1000), 0)
    into v_total from jsonb_array_elements(v_tl) e;
  if v_total = 0 then raise exception 'workout has no steps' using errcode = '22023'; end if;
  if p_mode = 'class' then
    loop
      v_code := lpad((floor(random() * 1000000))::int::text, 6, '0');
      exit when not exists (select 1 from sessions where join_code = v_code and status <> 'ended');
      v_try := v_try + 1; if v_try > 50 then raise exception 'could not allocate code'; end if;
    end loop;
  end if;
  insert into sessions (workout_id, host_id, mode, join_code, timeline, total_ms)
  values (p_workout, auth.uid(), p_mode, v_code, v_tl, v_total) returning id into v_id;
  -- Solo runner is their own participant; a class host is not scored.
  if p_mode = 'solo' then
    insert into session_participants (session_id, user_id) values (v_id, auth.uid());
  end if;
  return v_id;
end $$;

create or replace function public.join_session(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare s sessions;
begin
  select * into s from sessions where join_code = p_code and status <> 'ended';
  if s.id is null then raise exception 'code not found' using errcode = 'P0002'; end if;
  insert into session_participants (session_id, user_id, joined_offset_ms)
  values (s.id, auth.uid(), session_position_ms(s))
  on conflict (session_id, user_id) do nothing;               -- rejoin after refresh keeps original offset
  insert into session_events (session_id, user_id, type) values (s.id, auth.uid(), 'join');
  return s.id;
end $$;

-- ───────────────────── clock control (host only) ─────────────────────
create or replace function public.control_session(p_session uuid, p_action text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s sessions; v_pos int; v_idx int; v_item jsonb; v_target int; v_block int; e jsonb;
begin
  select * into s from sessions where id = p_session for update;
  if s.host_id is distinct from auth.uid() then raise exception 'host only' using errcode = '42501'; end if;
  if s.status = 'ended' then return session_state(p_session); end if;
  v_pos := session_position_ms(s);

  if p_action = 'start' and s.status = 'lobby' then
    update sessions set status = 'live', started_at = now(), clock_anchor_at = now(),
      clock_offset_ms = 0, clock_running = true where id = s.id;
    insert into session_events (session_id, user_id, type) values (s.id, auth.uid(), 'start');

  elsif p_action = 'pause' and s.clock_running then
    update sessions set status = 'paused', clock_offset_ms = v_pos, clock_running = false where id = s.id;
    insert into session_events (session_id, user_id, type) values (s.id, auth.uid(), 'pause');

  elsif p_action = 'resume' and not s.clock_running and s.status <> 'lobby' then
    update sessions set status = 'live', clock_anchor_at = now(), clock_running = true where id = s.id;
    insert into session_events (session_id, user_id, type) values (s.id, auth.uid(), 'resume');

  elsif p_action in ('skip_step', 'skip_block') and s.status in ('live', 'paused') then
    v_idx := timeline_index_at(s.timeline, v_pos);
    v_item := s.timeline -> v_idx;
    if p_action = 'skip_step' then
      v_target := (v_item ->> 'startMs')::int + (v_item ->> 'durationS')::int * 1000;
      -- user_id NULL = applies to every participant (no credit for the skipped step)
      insert into session_events (session_id, user_id, type, step_index) values (s.id, null, 'skip_step', v_idx);
    else
      v_block := (v_item ->> 'blockIndex')::int; v_target := s.total_ms;
      for e in select * from jsonb_array_elements(s.timeline) loop
        if (e ->> 'blockIndex')::int = v_block and (e ->> 'index')::int >= v_idx then
          insert into session_events (session_id, user_id, type, step_index)
          values (s.id, null, 'skip_block', (e ->> 'index')::int);
        elsif (e ->> 'blockIndex')::int > v_block then
          v_target := least(v_target, (e ->> 'startMs')::int);
        end if;
      end loop;
    end if;
    update sessions set clock_offset_ms = least(v_target, s.total_ms), clock_anchor_at = now() where id = s.id;

  elsif p_action = 'end' then
    update sessions set status = 'ended', ended_at = now(), clock_offset_ms = v_pos,
      clock_running = false where id = s.id;
    insert into session_events (session_id, user_id, type) values (s.id, auth.uid(), 'end');
    -- Finalise everyone who has not finished yet (partial XP).
    perform finalize_participant(s.id, sp.user_id)
      from session_participants sp where sp.session_id = s.id and sp.finished_at is null;
  end if;
  return session_state(p_session);
end $$;

-- Athlete picks a power-up between blocks. Max one per session; recorded so
-- the leaderboard can show it and stays honest.
create or replace function public.choose_power_up(p_session uuid, p_power power_up)
returns void language plpgsql security definer set search_path = public as $$
declare s sessions; v_block int;
begin
  select * into s from sessions where id = p_session;
  v_block := ((s.timeline -> timeline_index_at(s.timeline, session_position_ms(s))) ->> 'blockIndex')::int;
  update session_participants
     set power_up = p_power, power_up_block = v_block + 1   -- applies to the NEXT block
   where session_id = p_session and user_id = auth.uid() and power_up is null and finished_at is null;
  if not found then raise exception 'power-up already used' using errcode = '23505'; end if;
  insert into session_events (session_id, user_id, type, payload)
  values (p_session, auth.uid(), 'power_up', jsonb_build_object('power', p_power, 'block', v_block + 1));
end $$;

-- ───────────────────── scoring ─────────────────────
-- xp = Σ(completed step seconds × intensity multiplier) + 50 × completed blocks
--      + min(10 × streak_days, 100)  [+ power-up effects]
-- "Completed" is decided by the SERVER CLOCK, never by the client:
--   a step counts if it started at/after the participant joined, ended at or
--   before the clock position at finish, isn't a rest, and wasn't skipped.
create or replace function public.finalize_participant(p_session uuid, p_user uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s sessions; sp session_participants; e jsonb;
  v_pos int; v_mult numeric; v_step_xp numeric := 0; v_secs int := 0; v_work_total int := 0;
  v_blocks_done int := 0; v_block_bonus int := 0; v_streak_bonus int := 0; v_power_xp int := 0;
  v_skipped int[]; v_flags text[] := '{}'; v_verified boolean := true;
  v_pct numeric; v_total int; v_today date := (now() at time zone 'utc')::date;
  v_week date := date_trunc('week', (now() at time zone 'utc'))::date;
  st streaks; v_streak int; v_elapsed numeric; v_max_reps int; v_finisher_done boolean := false;
  b record; v_block_secs int; v_in_block numeric;
  v_code text; v_cond boolean; v_new_badges text[] := '{}';
begin
  select * into s from sessions where id = p_session;
  select * into sp from session_participants where session_id = p_session and user_id = p_user for update;
  if sp.user_id is null then raise exception 'not a participant' using errcode = '42501'; end if;
  if sp.finished_at is not null then
    return jsonb_build_object('xp', sp.xp_awarded, 'alreadyFinished', true);
  end if;

  -- Anti-cheat 1: must be a real, published (or since-archived) workout.
  if s.workout_id is null or not exists (select 1 from workouts w where w.id = s.workout_id
                                          and w.status in ('published', 'archived')) then
    v_flags := array_append(v_flags, 'unpublished_workout'); v_verified := false;
  end if;

  v_pos := session_position_ms(s);
  select coalesce(array_agg(step_index), '{}') into v_skipped from session_events
   where session_id = p_session and type in ('skip_step', 'skip_block')
     and (user_id is null or user_id = p_user);

  -- Per-step credit, grouped by block for the completion bonus.
  for b in select distinct (x ->> 'blockIndex')::int as bi, x ->> 'blockKind' as kind
             from jsonb_array_elements(s.timeline) x order by 1 loop
    v_block_secs := 0; v_in_block := 0;
    for e in select * from jsonb_array_elements(s.timeline) x where (x ->> 'blockIndex')::int = b.bi loop
      continue when e ->> 'type' = 'rest';
      v_work_total := v_work_total + (e ->> 'durationS')::int;
      if (e ->> 'startMs')::int >= sp.joined_offset_ms
         and (e ->> 'startMs')::int + (e ->> 'durationS')::int * 1000 <= v_pos
         and not ((e ->> 'index')::int = any (v_skipped)) then
        v_mult := case e ->> 'intensity' when 'hard' then 1.6 when 'medium' then 1.3 else 1.0 end;
        v_in_block := v_in_block + (e ->> 'durationS')::int * v_mult;
        v_block_secs := v_block_secs + (e ->> 'durationS')::int;
      else
        v_block_secs := -1000000;   -- any missed work step → block not complete
      end if;
    end loop;
    -- in-block credit counts even when the block is incomplete
    if v_block_secs > 0 then
      v_blocks_done := v_blocks_done + 1;
      if b.kind = 'finisher' then v_finisher_done := true; end if;
    end if;
    v_step_xp := v_step_xp + v_in_block;
    if sp.power_up = 'double_xp' and sp.power_up_block = b.bi then
      v_power_xp := v_power_xp + round(v_in_block)::int;
    end if;
  end loop;
  select coalesce(sum((x ->> 'durationS')::int), 0) into v_secs
    from jsonb_array_elements(s.timeline) x
   where x ->> 'type' <> 'rest' and (x ->> 'startMs')::int >= sp.joined_offset_ms
     and (x ->> 'startMs')::int + (x ->> 'durationS')::int * 1000 <= v_pos
     and not ((x ->> 'index')::int = any (v_skipped));
  v_block_bonus := 50 * v_blocks_done;
  if sp.power_up = 'team_boost' then v_power_xp := v_power_xp + 25; end if;

  -- Anti-cheat 2: credited work can't exceed wall-clock time since joining.
  v_elapsed := extract(epoch from (now() - sp.joined_at));
  if v_secs > v_elapsed + 5 then v_flags := array_append(v_flags, 'implausible_duration'); v_verified := false; end if;

  -- Anti-cheat 3: rep sanity (> 2 reps/second, or > 3× target) flags the run.
  select max((ev.payload ->> 'reps')::int) into v_max_reps from session_events ev
    join lateral (select x from jsonb_array_elements(s.timeline) x
                  where (x ->> 'index')::int = ev.step_index) t on true
   where ev.session_id = p_session and ev.user_id = p_user and ev.type = 'rep_count'
     and ((ev.payload ->> 'reps')::int > 2 * (t.x ->> 'durationS')::int
          or (ev.payload ->> 'reps')::int > 3 * coalesce((t.x ->> 'targetReps')::int, 1000));
  if v_max_reps is not null then v_flags := array_append(v_flags, 'rep_sanity'); v_verified := false; end if;

  -- Streak (only a session with ≥ 1 completed block counts as an active day).
  select * into st from streaks where user_id = p_user for update;
  if st.user_id is null then
    insert into streaks (user_id) values (p_user) returning * into st;
  end if;
  v_streak := st.current_days;
  if v_blocks_done > 0 then
    if st.last_active_date = v_today then
      null;
    elsif st.last_active_date = v_today - 1 then
      v_streak := v_streak + 1;
    elsif st.last_active_date = v_today - 2 and st.repair_used_week is distinct from v_week then
      v_streak := v_streak + 1;                                    -- repair token bridges one missed day
      update streaks set repair_used_week = v_week where user_id = p_user;
    else
      v_streak := 1;
    end if;
    update streaks set current_days = v_streak, longest_days = greatest(longest_days, v_streak),
      last_active_date = v_today where user_id = p_user;
    if st.last_active_date is distinct from v_today then
      v_streak_bonus := least(10 * v_streak, 100);                 -- once per day
    end if;
  end if;

  -- Ledger (insert-only, this function is the only writer).
  if v_step_xp > 0 then
    insert into xp_ledger (user_id, session_id, amount, reason, verified, detail)
    values (p_user, p_session, round(v_step_xp)::int, 'step', v_verified, jsonb_build_object('seconds', v_secs));
  end if;
  if v_block_bonus > 0 then
    insert into xp_ledger (user_id, session_id, amount, reason, verified, detail)
    values (p_user, p_session, v_block_bonus, 'block_bonus', v_verified, jsonb_build_object('blocks', v_blocks_done));
  end if;
  if v_streak_bonus > 0 then
    insert into xp_ledger (user_id, session_id, amount, reason, verified, detail)
    values (p_user, p_session, v_streak_bonus, 'streak_bonus', v_verified, jsonb_build_object('days', v_streak));
  end if;
  if v_power_xp > 0 then
    insert into xp_ledger (user_id, session_id, amount, reason, verified, detail)
    values (p_user, p_session, v_power_xp, 'power_up', v_verified, jsonb_build_object('power', sp.power_up));
  end if;

  v_pct := case when v_work_total = 0 then 0 else round(100.0 * v_secs / v_work_total, 2) end;
  update session_participants set finished_at = now(), completed_pct = v_pct, verified = v_verified,
    flags = v_flags, xp_awarded = round(v_step_xp)::int + v_block_bonus + v_streak_bonus + v_power_xp
   where session_id = p_session and user_id = p_user;
  insert into session_events (session_id, user_id, type, payload)
  values (p_session, p_user, 'end', jsonb_build_object('positionMs', v_pos));

  -- Badges (collect the ones newly earned by this run for the summary screen)
  for v_code, v_cond in select * from (values
      ('first_session', v_secs > 0),
      ('streak_3', v_streak >= 3),
      ('streak_7', v_streak >= 7),
      ('full_50', v_pct >= 100 and s.total_ms >= 47 * 60 * 1000),
      ('boss_slayer', v_finisher_done),
      ('consistent', (select count(*) from session_participants x where x.user_id = p_user
                      and x.finished_at >= v_week and x.completed_pct > 0) >= 5)) t(c, ok) loop
    if v_cond then
      insert into user_badges (user_id, badge_code, session_id) values (p_user, v_code, p_session) on conflict do nothing;
      if found then v_new_badges := array_append(v_new_badges, v_code); end if;
    end if;
  end loop;

  return jsonb_build_object('xp', round(v_step_xp)::int + v_block_bonus + v_streak_bonus + v_power_xp,
    'stepXp', round(v_step_xp)::int, 'blockBonus', v_block_bonus, 'streakBonus', v_streak_bonus,
    'powerUpXp', v_power_xp, 'blocksCompleted', v_blocks_done, 'completedSeconds', v_secs,
    'completedPct', v_pct, 'streak', v_streak, 'verified', v_verified, 'flags', to_jsonb(v_flags),
    'newBadges', to_jsonb(v_new_badges));
end $$;

-- Athlete "End session" (or natural finish): finalise only yourself.
create or replace function public.complete_session(p_session uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  return finalize_participant(p_session, auth.uid());
end $$;

-- ───────────────────── weekly challenge ─────────────────────
create or replace function public.ensure_weekly_challenge()
returns challenges language plpgsql security definer set search_path = public as $$
declare
  v_week date := date_trunc('week', (now() at time zone 'utc'))::date;
  c challenges; v_n int := extract(week from v_week)::int % 3;
begin
  select * into c from challenges where week_start = v_week;
  if c.id is null then
    insert into challenges (week_start, kind, target)
    values (v_week, (array['sessions', 'minutes', 'xp'])[v_n + 1],
            (array[3, 120, 2500])[v_n + 1])
    on conflict (week_start) do nothing returning * into c;
    if c.id is null then select * into c from challenges where week_start = v_week; end if;
  end if;
  return c;
end $$;

-- ───────────────────── account deletion ─────────────────────
-- Cascades profile → xp_ledger, participants, badges, streaks ⇒ leaderboard rows vanish.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = public, auth as $$
begin
  delete from auth.users where id = auth.uid();
end $$;

-- Lock down execution: internal helpers aren't callable from the API.
revoke execute on function public.finalize_participant(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.build_timeline(uuid) from public, anon, authenticated;
grant execute on function public.peek_session(text) to anon, authenticated;
grant execute on function public.open_session(uuid, session_mode),
                          public.join_session(text),
                          public.control_session(uuid, text),
                          public.session_state(uuid),
                          public.choose_power_up(uuid, power_up),
                          public.complete_session(uuid),
                          public.ensure_weekly_challenge(),
                          public.delete_my_account()
  to authenticated;
