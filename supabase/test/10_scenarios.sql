-- Scenario tests for the trusted functions + RLS. Each block raises on failure.
\set coach   '''00000000-0000-4000-8000-000000000001'''
\set athlete '''00000000-0000-4000-8000-00000000e001'''
\set cheat   '''00000000-0000-4000-8000-00000000e002'''

insert into auth.users (id, raw_user_meta_data, is_anonymous) values
  (:athlete, '{"display_name":"Test Runner"}', true),
  (:cheat,   '{"display_name":"Rep Machine","role":"trainer"}', false);

-- Seed sanity
do $$ begin
  assert (select count(*) from profiles where role = 'athlete') = 7, 'athlete profiles';
  assert (select role from profiles where id = '00000000-0000-4000-8000-00000000e002') = 'trainer', 'role from metadata';
  assert (select total_ms from sessions where join_code = '246810') = 3000000, 'seed session is 50:00';
  assert (select jsonb_array_length(timeline) from sessions where join_code = '246810') = 81, 'timeline items';
  assert (select count(*) from leaderboard_all_time) = 6, 'six seeded athletes on all-time board';
  assert (select count(*) from challenges) = 1, 'weekly challenge exists';
end $$;

-- ── Class flow: coach starts, athlete joins, ends at 20:00 ──
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e001', false);
select join_session('246810') is not null as joined;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
set role authenticated;
select control_session('00000000-0000-4000-8000-0000000000c1', 'start') ->> 'status' as started;
reset role;
-- fast-forward the authoritative clock and the join time by 20 minutes
update sessions set clock_anchor_at = now() - interval '20 minutes' where id = '00000000-0000-4000-8000-0000000000c1';
update session_participants set joined_at = now() - interval '20 minutes' where user_id = :athlete;

set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e001', false);
do $$ declare r jsonb; begin
  r := complete_session('00000000-0000-4000-8000-0000000000c1');
  raise notice 'partial result: %', r;
  assert (r ->> 'stepXp')::int = 1185, 'step xp at 20:00 (got ' || (r ->> 'stepXp') || ')';
  assert (r ->> 'blockBonus')::int = 100, 'two blocks completed';
  assert (r ->> 'streakBonus')::int = 10, 'day-one streak bonus';
  assert (r ->> 'xp')::int = 1295, 'total partial xp';
  assert (r ->> 'verified')::boolean, 'verified';
  assert r -> 'newBadges' ? 'first_session', 'first_session badge reported';
  -- second call is idempotent
  assert (complete_session('00000000-0000-4000-8000-0000000000c1') ->> 'alreadyFinished')::boolean, 'idempotent';
end $$;

-- ── RLS ──
do $$ begin
  begin
    insert into xp_ledger (user_id, amount, reason) values ('00000000-0000-4000-8000-00000000e001', 9999, 'step');
    raise exception 'xp_ledger insert should be denied';
  exception when insufficient_privilege then null; end;
  begin
    update profiles set role = 'trainer' where id = '00000000-0000-4000-8000-00000000e001';
    raise exception 'role escalation should be denied';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from profiles) = 1, 'can only see own profile';
  assert (select count(*) from xp_ledger) = 3, 'can only see own ledger rows';
  assert exists (select 1 from leaderboard_week where display_name = 'Test Runner' and xp = 1295), 'on weekly board';
  assert (select count(*) from workouts where status <> 'published') = 0, 'no drafts visible';
  begin
    update workouts set title = 'hacked';
    assert not found, 'athlete cannot edit workouts';
  end;
end $$;
reset role;

-- ── Anti-cheat: absurd rep count flags the run as unverified ──
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);
set role authenticated;
do $$ declare sid uuid; r jsonb; begin
  sid := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  perform control_session(sid, 'start');
  insert into session_events (session_id, user_id, type, step_index, payload)
  values (sid, '00000000-0000-4000-8000-00000000e002', 'rep_count', 10, '{"reps": 999}');
  r := complete_session(sid);
  assert not (r ->> 'verified')::boolean, 'rep sanity should flag';
  assert r -> 'flags' ? 'rep_sanity', 'flag recorded';
  assert (r ->> 'xp')::int = 0, 'no time elapsed → no xp';
end $$;
reset role;

-- ── Host skip: skipped steps earn nothing; skip_block jumps to next block ──
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', false);
set role authenticated;
do $$ declare sid uuid; st jsonb; begin
  sid := open_session('00000000-0000-4000-8000-0000000000a1', 'class');
  assert (select join_code from sessions where id = sid) ~ '^[0-9]{6}$', 'join code format';
  perform control_session(sid, 'start');
  st := control_session(sid, 'skip_block');
  assert (st ->> 'positionMs')::int between 480000 and 481000, 'skip_block lands on skill block (' || (st ->> 'positionMs') || ')';
  st := control_session(sid, 'pause');
  assert not (st ->> 'running')::boolean, 'paused';
  st := control_session(sid, 'end');
  assert st ->> 'status' = 'ended', 'ended';
end $$;
reset role;

-- ── Account deletion removes leaderboard entries ──
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e001', false);
set role authenticated;
select delete_my_account();
reset role;
do $$ begin
  assert not exists (select 1 from leaderboard_week where display_name = 'Test Runner'), 'deleted user gone from board';
  assert not exists (select 1 from xp_ledger where user_id = '00000000-0000-4000-8000-00000000e001'), 'ledger rows removed';
end $$;

-- ── Builder: atomic save, owner-only, publish guard, alt constraint ──
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);  -- "Rep Machine" is a trainer
set role authenticated;
do $$ declare wid uuid; sid uuid; begin
  insert into workouts (owner_id, title) values ('00000000-0000-4000-8000-00000000e002', 'Mine') returning id into wid;
  begin
    update workouts set status = 'published' where id = wid;
    raise exception 'publishing empty workout should fail';
  exception when invalid_parameter_value then null; end;
  perform save_workout(wid, '{"title":"Quick 10","targetSeconds":600,"blocks":[{"id":"11111111-1111-4111-8111-111111111111","kind":"main","title":"A","rounds":2,"restBetweenStepsSeconds":15,"steps":[{"id":"22222222-2222-4222-8222-222222222222","name":"Squats","type":"time","durationSeconds":40,"intensity":"medium","equipment":["mat"]},{"id":"33333333-3333-4333-8333-333333333333","name":"Jumps","type":"time","durationSeconds":30,"intensity":"hard","isHighImpact":true,"lowImpactAlternative":"Step-ups"}]}]}');
  assert (select count(*) from workout_steps st join workout_blocks b on b.id = st.block_id where b.workout_id = wid) = 2, 'steps saved';
  assert (select equipment from workout_steps where id = '22222222-2222-4222-8222-222222222222') = '{mat}', 'equipment saved';
  update workouts set status = 'published' where id = wid;
  assert (select published_at is not null from workouts where id = wid), 'published_at set';
  sid := open_session(wid, 'class');
  assert (select jsonb_array_length(timeline) = 7 and total_ms = 185000 from sessions where id = sid),
    'timeline: 4 steps + 3 rests = 3:05';
  -- high-impact step without an alternative is rejected, and the whole save rolls back
  begin
    perform save_workout(wid, '{"title":"Broken","blocks":[{"id":"44444444-4444-4444-8444-444444444444","kind":"main","title":"B","steps":[{"id":"55555555-5555-4555-8555-555555555555","name":"Burpees","type":"time","durationSeconds":30,"intensity":"hard","isHighImpact":true}]}]}');
    raise exception 'missing alternative should fail';
  exception when check_violation then null; end;
  assert (select title from workouts where id = wid) = 'Quick 10', 'failed save rolled back';
  -- someone else's workout
  begin
    perform save_workout('00000000-0000-4000-8000-0000000000a1', '{"title":"hijack","blocks":[]}');
    raise exception 'saving another coach''s workout should fail';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ── Slice 4: power-ups (server-validated window, one per run), boosts, effort ──
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);
set role authenticated;
do $$ declare sid uuid; sid2 uuid; r jsonb; n int; begin
  sid := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  perform control_session(sid, 'start');
  -- too early: 0:00 is not in the last 30 s of the warm-up
  begin
    perform choose_power_up(sid, 'double_xp', 1);
    raise exception 'pick outside the window should fail';
  exception when invalid_parameter_value then null; end;
  reset role;
  update sessions set clock_anchor_at = now() - interval '460 seconds' where id = sid;  -- 7:40, 20 s before the skill block
  set role authenticated;
  begin
    perform choose_power_up(sid, 'double_xp', 3);
    raise exception 'pick for a far block should fail';
  exception when invalid_parameter_value then null; end;
  r := choose_power_up(sid, 'extra_rest', 1);
  assert jsonb_array_length(r -> 'skipped') >= 1, 'extra rest skips the first steps of the next block';
  select count(*) into n from session_events where session_id = sid and type = 'skip_step'
     and payload ->> 'reason' = 'extra_rest';
  assert n = jsonb_array_length(r -> 'skipped'), 'skips recorded as events';
  begin
    perform choose_power_up(sid, 'double_xp', 1);
    raise exception 'second power-up should fail';
  exception when unique_violation then null; end;
  assert (session_state(sid) ->> 'boosts')::int = 0, 'no boosts yet';
  -- effort before finishing: no row may be updated
  update session_participants set effort_rating = 4 where session_id = sid;
  get diagnostics n = row_count;
  assert n = 0, 'cannot rate an unfinished run';
  perform complete_session(sid);
  update session_participants set effort_rating = 4 where session_id = sid;
  get diagnostics n = row_count;
  assert n = 1, 'can rate own finished run';

  -- team boost shows in session_state
  sid2 := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  perform control_session(sid2, 'start');
  reset role;
  update sessions set clock_anchor_at = now() - interval '470 seconds' where id = sid2;
  set role authenticated;
  perform choose_power_up(sid2, 'team_boost', 1);
  assert (session_state(sid2) ->> 'boosts')::int = 1, 'boost counted';
  assert (complete_session(sid2) ->> 'powerUpXp')::int = 25, 'team boost +25 xp';
end $$;
reset role;

-- ── Slice 5: friends need consent; friends board; challenge; history ──
-- (athlete e001 was deleted above; use the trainer e002 and seeded athletes)
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);
set role authenticated;
do $$ declare st text; code_swift text; code_me text; begin
  -- direct writes are gone: no self-accepted friendships
  begin
    insert into friendships (user_id, friend_id, accepted)
    values ('00000000-0000-4000-8000-00000000e002', '00000000-0000-4000-8000-000000000101', true);
    raise exception 'direct friendship insert should be denied';
  exception when insufficient_privilege then null; end;
  select friend_code into code_me from profiles where id = '00000000-0000-4000-8000-00000000e002';
  assert code_me ~ '^[0-9A-F]{8}$', 'own friend code';
  assert add_friend(code_me) = 'self', 'cannot add yourself';
  assert add_friend('nope') = 'not_found', 'unknown code';
  code_swift := friend_code_for('00000000-0000-4000-8000-000000000101');
  assert add_friend(lower(substr(code_swift, 1, 4)) || '-' || substr(code_swift, 5)) = 'requested', 'request sent (code is case/dash-insensitive)';
  assert (select status from my_friends() where user_id = '00000000-0000-4000-8000-000000000101') = 'outgoing', 'outgoing listed';
  -- not a friend yet → Swift Falcon is not on my friends board
  assert not exists (select 1 from leaderboard_friends() where user_id = '00000000-0000-4000-8000-000000000101'), 'pending ≠ friend';
end $$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-000000000101', false);
set role authenticated;
do $$ begin
  assert (select status from my_friends() where user_id = '00000000-0000-4000-8000-00000000e002') = 'incoming', 'incoming listed';
  perform respond_friend('00000000-0000-4000-8000-00000000e002', true);
end $$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);
set role authenticated;
do $$ declare r jsonb; n int; begin
  assert exists (select 1 from leaderboard_friends() where user_id = '00000000-0000-4000-8000-000000000101'), 'accepted → on friends board';
  -- rank depends on the weekday (weeks start Monday, demo runs are 2–480 h old), so check it's a real rank on a 2-person board
  assert (select rank from leaderboard_friends() where user_id = '00000000-0000-4000-8000-000000000101') in (1, 2), 'Swift Falcon is ranked on the friends board';
  perform remove_friend('00000000-0000-4000-8000-000000000101');
  assert not exists (select 1 from my_friends()), 'unfriended';

  r := weekly_challenge();
  assert r ->> 'kind' in ('sessions', 'minutes', 'xp') and (r ->> 'target')::int > 0, 'challenge shape';
  assert (r ->> 'progress')::int <= (r ->> 'target')::int, 'progress capped at target';
  assert (r ->> 'active')::int >= 1, 'someone is active this week';
  assert not (r ? 'users'), 'no per-user data in the challenge';

  select count(*) into n from my_history();
  assert n >= 3, 'history lists own finished runs (got ' || n || ')';
  assert (select bool_and(finished_at is not null) from my_history()), 'only finished runs';
end $$;
reset role;

-- ── Finish grace (0008): a finish within 1.5 s of the total counts as the full run ──
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);
set role authenticated;
do $$ declare sid uuid; r jsonb; tot int; begin
  sid := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  perform control_session(sid, 'start');
  reset role;
  select total_ms into tot from sessions where id = sid;
  update sessions set clock_anchor_at = now() - make_interval(secs => (tot - 500) / 1000.0) where id = sid;
  update session_participants set joined_at = now() - make_interval(secs => tot / 1000.0) where session_id = sid;
  set role authenticated;
  r := complete_session(sid);
  assert (r ->> 'completedPct')::numeric = 100, 'complete 0.5 s early credits the whole run (got ' || (r ->> 'completedPct') || ')';

  sid := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  perform control_session(sid, 'start');
  reset role;
  update sessions set clock_anchor_at = now() - make_interval(secs => (tot - 500) / 1000.0) where id = sid;
  set role authenticated;
  perform control_session(sid, 'end');
  assert (select clock_offset_ms from sessions where id = sid) = tot, 'end 0.5 s early snaps the clock to the total';

  sid := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  perform control_session(sid, 'start');
  reset role;
  update sessions set clock_anchor_at = now() - make_interval(secs => (tot - 5000) / 1000.0) where id = sid;
  set role authenticated;
  perform control_session(sid, 'end');
  assert (select clock_offset_ms from sessions where id = sid) < tot - 4000, 'an end 5 s early stays early';
end $$;
reset role;

-- ── Hardening (0009): trainer-only workouts, least privilege, XP-farming caps, parallel runs ──
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e001', false);  -- athlete
set role authenticated;
do $$ begin
  begin
    insert into workouts (owner_id, title) values ('00000000-0000-4000-8000-00000000e001', 'Sneaky');
    raise exception 'athlete created a workout';
  exception when insufficient_privilege then null; end;
  begin
    truncate xp_ledger;
    raise exception 'truncate allowed';
  exception when insufficient_privilege then null; end;
  begin
    insert into session_events (session_id, user_id, type, server_ts)
    values ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-00000000e001', 'skip_step', now() - interval '1 day');
    raise exception 'client set server_ts';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);  -- trainer
set role authenticated;
do $$ declare wid uuid; sid uuid; r jsonb; begin
  insert into workouts (owner_id, title) values ('00000000-0000-4000-8000-00000000e002', 'Tiny blocks') returning id into wid;
  perform save_workout(wid, '{"title":"Tiny blocks","targetSeconds":300,"blocks":[
    {"id":"61111111-1111-4111-8111-111111111111","kind":"main","title":"A","rounds":1,"restBetweenStepsSeconds":0,"steps":[{"id":"62222222-2222-4222-8222-222222222222","name":"Tap","type":"time","durationSeconds":5,"intensity":"easy"}]},
    {"id":"63333333-3333-4333-8333-333333333333","kind":"main","title":"B","rounds":1,"restBetweenStepsSeconds":0,"steps":[{"id":"64444444-4444-4444-8444-444444444444","name":"Tap","type":"time","durationSeconds":5,"intensity":"easy"}]},
    {"id":"65555555-5555-4555-8555-555555555555","kind":"main","title":"C","rounds":1,"restBetweenStepsSeconds":0,"steps":[{"id":"66666666-6666-4666-8666-666666666666","name":"Tap","type":"time","durationSeconds":5,"intensity":"easy"}]}]}');
  update workouts set status = 'published' where id = wid;
  sid := open_session(wid, 'solo');
  perform control_session(sid, 'start');
  reset role;
  update sessions set clock_anchor_at = now() - interval '60 seconds' where id = sid;
  update session_participants set joined_at = now() - interval '60 seconds' where session_id = sid;
  set role authenticated;
  r := complete_session(sid);
  assert (r ->> 'blocksCompleted')::int = 3, 'three tiny blocks completed';
  assert (r ->> 'blockBonus')::int = 15, 'block bonus capped at 15 credited seconds (got ' || (r ->> 'blockBonus') || ')';
end $$;
reset role;

insert into auth.users (id, raw_user_meta_data) values ('00000000-0000-4000-8000-00000000e003', '{"display_name":"Two Tabs"}');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e003', false);
set role authenticated;
do $$ declare a uuid; b uuid; c uuid; r jsonb; begin
  a := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  b := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  perform control_session(a, 'start');
  perform control_session(b, 'start');
  reset role;
  update sessions set clock_anchor_at = now() - interval '10 minutes' where id in (a, b);
  update session_participants set joined_at = now() - interval '10 minutes' where session_id in (a, b);
  set role authenticated;
  r := complete_session(a);
  assert (r ->> 'verified')::boolean, 'first run verified';
  r := complete_session(b);
  assert not (r ->> 'verified')::boolean and r -> 'flags' ? 'overlapping_runs', 'parallel run flagged (got ' || (r ->> 'flags') || ')';

  -- a later run that doesn't overlap stays verified
  reset role;
  update session_participants set finished_at = now() - interval '30 minutes', joined_at = now() - interval '40 minutes'
   where user_id = '00000000-0000-4000-8000-00000000e003';
  set role authenticated;
  c := open_session('00000000-0000-4000-8000-0000000000a1', 'solo');
  perform control_session(c, 'start');
  reset role;
  update sessions set clock_anchor_at = now() - interval '10 minutes' where id = c;
  update session_participants set joined_at = now() - interval '10 minutes' where session_id = c;
  set role authenticated;
  r := complete_session(c);
  assert (r ->> 'verified')::boolean, 'sequential run verified (got ' || (r ->> 'flags') || ')';
end $$;
reset role;

-- ── Privacy (0009): classmates can't read each other's runs; effort ratings stay private ──
insert into auth.users (id, raw_user_meta_data) values ('00000000-0000-4000-8000-00000000e004', '{"display_name":"Classmate"}');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);  -- trainer hosts
set role authenticated;
select set_config('fq.sid', open_session((select id from workouts where title = 'Tiny blocks'), 'class')::text, false);
reset role;
insert into session_participants (session_id, user_id, finished_at, effort_rating) values
  (current_setting('fq.sid')::uuid, '00000000-0000-4000-8000-00000000e003', now(), 3),
  (current_setting('fq.sid')::uuid, '00000000-0000-4000-8000-00000000e004', now(), 5);
insert into session_events (session_id, user_id, type, step_index, payload)
values (current_setting('fq.sid')::uuid, '00000000-0000-4000-8000-00000000e004', 'rep_count', 0, '{"reps":3}');
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e003', false);
set role authenticated;
do $$ declare n int; sid uuid := current_setting('fq.sid')::uuid; begin
  select count(*) into n from session_participants where session_id = sid;
  assert n = 1, 'athlete sees only their own participant row (got ' || n || ')';
  select count(*) into n from session_events where session_id = sid;
  assert n = 0, 'athlete cannot see a classmate''s events (got ' || n || ')';
  begin
    perform effort_rating from session_participants limit 1;
    raise exception 'effort_rating readable';
  exception when insufficient_privilege then null; end;
  assert my_effort(sid) = 3, 'own rating via my_effort()';
  begin
    perform class_effort(sid);
    raise exception 'athlete read the class effort';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);  -- host
set role authenticated;
do $$ declare r jsonb; n int; sid uuid := current_setting('fq.sid')::uuid; begin
  select count(*) into n from session_participants where session_id = sid;
  assert n = 2, 'host sees both athletes (got ' || n || ')';
  r := class_effort(sid);
  assert (r ->> 'avg')::numeric = 4 and (r ->> 'rated')::int = 2, 'host gets only the average (got ' || r || ')';
end $$;
reset role;

-- ── 0010: the roster is names only ──
do $$ begin
  assert (select proargnames from pg_proc where proname = 'session_roster')
         = '{p_session,user_id,display_name,avatar_hue}', 'session_roster returns user_id, display_name, avatar_hue only';
  assert not has_function_privilege('anon', 'public.session_roster(uuid)', 'execute'), 'anon cannot call the roster';
end $$;

-- ── 0011: Supabase advisor fixes ──
do $$
declare v_bad text;
begin
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.proname <> 'peek_session'
     and has_function_privilege('anon', p.oid, 'execute') and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
  assert v_bad is null, 'anon can only run peek_session, but can also run: ' || coalesce(v_bad, '');
  assert has_function_privilege('anon', 'public.peek_session(text)', 'execute'), 'anon can check a join code';
  assert has_function_privilege('authenticated', 'public.join_session(text)', 'execute'), 'signed-in users can still join';
  assert not has_function_privilege('authenticated', 'public.handle_new_user()', 'execute'), 'trigger functions are not callable';
  select string_agg(polname, ', ') into v_bad from pg_policy
   where (coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''))
         ~ '(^|[^T] )auth\.uid\(\)' and polrelid::regclass::text like 'public.%'
     and replace(coalesce(pg_get_expr(polqual, polrelid), '') || coalesce(pg_get_expr(polwithcheck, polrelid), ''),
                 'SELECT auth.uid()', '') like '%auth.uid()%';
  assert v_bad is null, 'policies still call auth.uid() per row: ' || coalesce(v_bad, '');
  select string_agg(p.oid::regprocedure::text, ', ') into v_bad
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and p.prokind = 'f' and p.proconfig is null and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e');
  assert v_bad is null, 'functions without a fixed search_path: ' || coalesce(v_bad, '');
end $$;
-- signed-out visitors can still read the public leaderboard and peek a code
set role anon;
select count(*) >= 0 as anon_reads_leaderboard from public.leaderboard_all_time;
select count(*) >= 0 as anon_reads_week from public.leaderboard_week;
select count(*) >= 0 as anon_peeks from public.peek_session('000000');
reset role;

-- ── 0012: class chat and reactions ──
do $$
declare sid uuid; code text; v jsonb; denied boolean := false;
  coach constant text := '00000000-0000-4000-8000-000000000001';
  a constant text := '00000000-0000-4000-8000-000000000101';
  b constant text := '00000000-0000-4000-8000-000000000102';
  outsider constant text := '00000000-0000-4000-8000-000000000103';
begin
  perform set_config('request.jwt.claim.sub', coach, false);
  sid := open_session('00000000-0000-4000-8000-0000000000a1', 'class');
  select join_code into code from sessions where id = sid;

  perform set_config('request.jwt.claim.sub', a, false);
  perform join_session(code);
  assert send_chat(sid, 'text', E'  hello \n  there ') = 'ok', 'athlete can chat';
  assert send_chat(sid, 'text', 'again') = 'too_fast', 'text rate limit';
  assert send_chat(sid, 'reaction', '💪') = 'ok', 'reactions have their own limit';
  assert send_chat(sid, 'reaction', '🍕') = 'invalid', 'only the four reactions';
  assert send_chat(sid, 'text', repeat('x', 141)) = 'invalid', '140 characters max';
  assert send_chat(sid, 'text', '   ') = 'invalid', 'blank message refused';

  perform set_config('request.jwt.claim.sub', outsider, false);
  assert send_chat(sid, 'text', 'hi') = 'closed', 'outsiders cannot send';
  assert list_chat(sid) is null, 'outsiders cannot read';

  perform set_config('request.jwt.claim.sub', coach, false);
  assert send_chat(sid, 'text', 'Great work!') = 'ok', 'host can chat';
  v := list_chat(sid);
  assert (v ->> 'isHost')::boolean, 'host flag';
  assert jsonb_array_length(v -> 'messages') = 3, 'history has 3 messages';
  assert v -> 'messages' -> 0 ->> 'body' = 'hello there', 'whitespace collapsed';
  assert (v -> 'messages' -> 2 ->> 'isHost')::boolean, 'coach message marked';
  assert jsonb_array_length(list_chat(sid, (v -> 'messages' -> 1 ->> 'id')::bigint) -> 'messages') = 1, 'after-cursor returns newer only';
  assert not (v -> 'messages' -> 0) ? 'effort', 'names only';

  perform set_chat_muted(sid, a::uuid, true);
  assert list_chat(sid) -> 'mutedIds' ? a, 'host sees who is muted';
  perform set_config('request.jwt.claim.sub', a, false);
  assert send_chat(sid, 'reaction', '🔥') = 'muted', 'muted: no reactions';
  assert (list_chat(sid) ->> 'muted')::boolean, 'athlete sees they are muted';
  assert list_chat(sid) -> 'mutedIds' = '[]'::jsonb, 'athletes do not see the mute list';
  begin perform set_chat_enabled(sid, false); exception when others then denied := true; end;
  assert denied, 'athletes cannot turn chat off';

  perform set_config('request.jwt.claim.sub', coach, false);
  perform set_chat_enabled(sid, false);
  perform set_config('request.jwt.claim.sub', b, false);
  perform join_session(code);
  assert send_chat(sid, 'text', 'hi') = 'off', 'chat off blocks text';
  assert send_chat(sid, 'reaction', '👏') = 'ok', 'reactions still work with chat off';

  perform set_config('request.jwt.claim.sub', coach, false);
  perform control_session(sid, 'start');
  perform control_session(sid, 'end');
  assert not exists (select 1 from session_messages where session_id = sid), 'messages deleted when the class ends';
  assert send_chat(sid, 'reaction', '💪') = 'closed', 'no chat after the end';
end $$;
-- the table itself is closed to clients
set role authenticated;
do $$ begin
  perform 1 from public.session_messages;
  raise exception 'session_messages should not be readable';
exception when insufficient_privilege then null; end $$;
reset role;

-- ── Beat game tempo (0013): saved, checked, frozen into the timeline ──
select set_config('request.jwt.claim.sub', '00000000-0000-4000-8000-00000000e002', false);
set role authenticated;
do $$ declare wid uuid; sid uuid; tl jsonb; bad boolean := false; begin
  insert into workouts (owner_id, title) values ('00000000-0000-4000-8000-00000000e002', 'Tempo') returning id into wid;
  perform save_workout(wid, '{"title":"Tempo","blocks":[{"id":"66666666-6666-4666-8666-666666666666","kind":"main","title":"T","rounds":1,"restBetweenStepsSeconds":10,"steps":[{"id":"77777777-7777-4777-8777-777777777777","name":"Squats","type":"time","durationSeconds":36,"intensity":"medium","tempo":{"down":3,"hold":2,"up":1}},{"id":"88888888-8888-4888-8888-888888888888","name":"Plank","type":"hold","durationSeconds":30,"intensity":"medium","tempo":null}]}]}');
  assert (select tempo from workout_steps where id = '77777777-7777-4777-8777-777777777777') = '{"down":3,"hold":2,"up":1}'::jsonb, 'tempo saved';
  assert (select tempo is null from workout_steps where id = '88888888-8888-4888-8888-888888888888'), 'null tempo stays SQL null';
  update workouts set status = 'published' where id = wid;
  sid := open_session(wid, 'class');
  select timeline into tl from sessions where id = sid;
  assert tl -> 0 -> 'tempo' = '{"down":3,"hold":2,"up":1}'::jsonb, 'timeline carries the tempo';
  assert tl -> 1 ->> 'type' = 'rest' and jsonb_typeof(tl -> 1 -> 'tempo') = 'null', 'rests have no tempo';
  begin
    update workout_steps set tempo = '{"down":0,"hold":2,"up":1}' where id = '77777777-7777-4777-8777-777777777777';
  exception when check_violation then bad := true; end;
  assert bad, 'down must be at least 1 s'; bad := false;
  begin
    update workout_steps set tempo = '{"down":3,"hold":2,"up":1,"x":1}' where id = '77777777-7777-4777-8777-777777777777';
  exception when check_violation then bad := true; end;
  assert bad, 'no extra keys'; bad := false;
  begin
    update workout_steps set tempo = '{"down":2.5,"hold":2,"up":1}' where id = '77777777-7777-4777-8777-777777777777';
  exception when check_violation then bad := true; end;
  assert bad, 'whole seconds only';
end $$;
reset role;
