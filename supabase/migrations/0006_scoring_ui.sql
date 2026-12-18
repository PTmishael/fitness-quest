-- Fitness Quest — 0006 scoring UI support (slice 4)
--   * choose_power_up() now takes the target block and checks it against the
--     server clock (offered in the last 30 s of a block, 5 s grace after).
--     Mirrors src/lib/powerups.ts.
--   * "+30 s rest" is honest: the work steps that start in the first 30 s of
--     that block are recorded as skipped, so they earn no XP.
--   * session_state() reports how many athletes used "team boost" (class banner).
--   * Effort rating: own row, only once the run is finished.

drop function if exists public.choose_power_up(uuid, power_up);

create or replace function public.choose_power_up(p_session uuid, p_power power_up, p_block int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  s sessions; v_pos int; v_cur int; v_cur_end int; v_start int; v_skipped int[] := '{}';
begin
  select * into s from sessions where id = p_session;
  if s.id is null or s.status <> 'live' then
    raise exception 'session is not live' using errcode = '22023';
  end if;
  if not exists (select 1 from session_participants where session_id = p_session and user_id = auth.uid()) then
    raise exception 'not a participant' using errcode = '42501';
  end if;
  v_pos := session_position_ms(s);
  select (x ->> 'blockIndex')::int into v_cur from jsonb_array_elements(s.timeline) x
   where v_pos >= (x ->> 'startMs')::int and v_pos < (x ->> 'startMs')::int + (x ->> 'durationS')::int * 1000
   limit 1;
  select max((x ->> 'startMs')::int + (x ->> 'durationS')::int * 1000) into v_cur_end
    from jsonb_array_elements(s.timeline) x where (x ->> 'blockIndex')::int = v_cur;
  select min((x ->> 'startMs')::int) into v_start
    from jsonb_array_elements(s.timeline) x where (x ->> 'blockIndex')::int = p_block;
  if v_cur is null or v_start is null or not (
       (p_block = v_cur + 1 and v_cur_end - v_pos <= 30000)     -- last 30 s of the current block
    or (p_block = v_cur and v_pos - v_start < 5000)) then         -- landed just after the change
    raise exception 'no power-up on offer now' using errcode = '22023';
  end if;

  update session_participants set power_up = p_power, power_up_block = p_block
   where session_id = p_session and user_id = auth.uid() and power_up is null and finished_at is null;
  if not found then raise exception 'power-up already used' using errcode = '23505'; end if;

  if p_power = 'extra_rest' then
    select coalesce(array_agg((x ->> 'index')::int order by (x ->> 'index')::int), '{}') into v_skipped
      from jsonb_array_elements(s.timeline) x
     where (x ->> 'blockIndex')::int = p_block and x ->> 'type' <> 'rest'
       and (x ->> 'startMs')::int < v_start + 30000;
    insert into session_events (session_id, user_id, type, step_index, payload)
    select p_session, auth.uid(), 'skip_step', i, '{"reason": "extra_rest"}'::jsonb from unnest(v_skipped) i;
  end if;
  insert into session_events (session_id, user_id, type, payload)
  values (p_session, auth.uid(), 'power_up', jsonb_build_object('power', p_power, 'block', p_block));
  return jsonb_build_object('power', p_power, 'block', p_block, 'skipped', to_jsonb(v_skipped));
end $$;

create or replace function public.session_state(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s sessions;
begin
  if not is_session_member(p_session) then raise exception 'not a member' using errcode = '42501'; end if;
  select * into s from sessions where id = p_session;
  return jsonb_build_object('id', s.id, 'status', s.status, 'joinCode', s.join_code, 'mode', s.mode,
    'positionMs', session_position_ms(s), 'running', s.clock_running, 'totalMs', s.total_ms,
    'serverNow', (extract(epoch from now()) * 1000)::bigint,
    'participants', (select count(*) from session_participants where session_id = s.id),
    'boosts', (select count(*) from session_participants where session_id = s.id and power_up = 'team_boost'));
end $$;

-- Effort can only be rated on your own finished run.
drop policy if exists participants_rate_own on public.session_participants;
create policy participants_rate_own on public.session_participants for update
  using (user_id = auth.uid() and finished_at is not null)
  with check (user_id = auth.uid() and finished_at is not null);

revoke execute on function public.choose_power_up(uuid, power_up, int) from public, anon;
grant execute on function public.choose_power_up(uuid, power_up, int) to authenticated;
