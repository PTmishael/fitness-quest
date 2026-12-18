-- Fitness Quest — 0007 community (slice 5)
--   * Friend codes + consent-based friendships. Fixes 0002, where the
--     friendships policy let a user insert an already-accepted friendship
--     with anyone. All writes now go through the functions below.
--   * leaderboard_friends(): same tie-break as the public boards
--     (XP, then sessions, then earliest to reach the total).
--   * weekly_challenge(): this week's goal + your own progress + aggregate
--     counts only (how many reached it), never other people's numbers.
--   * my_history(): your finished runs, newest first.

-- ── friend codes ────────────────────────────────────────────────────
-- Deterministic from the user id (8 hex chars), so seeds and the Demo store agree.
create or replace function public.friend_code_for(p_id uuid) returns text
language sql immutable as $$ select upper(substr(encode(sha256(convert_to(p_id::text, 'UTF8')), 'hex'), 1, 8)) $$;

alter table public.profiles add column if not exists friend_code text;
update public.profiles set friend_code = friend_code_for(id) where friend_code is null;
alter table public.profiles alter column friend_code set not null;
create unique index if not exists profiles_friend_code_idx on public.profiles (friend_code);

create or replace function public.set_friend_code() returns trigger
language plpgsql as $$ begin new.friend_code := friend_code_for(new.id); return new; end $$;
drop trigger if exists profiles_friend_code on public.profiles;
create trigger profiles_friend_code before insert on public.profiles
  for each row execute function public.set_friend_code();

-- ── friendships: read your own, write only through functions ────────
drop policy if exists friendships_rw on public.friendships;
create policy friendships_read_own on public.friendships for select
  using (user_id = auth.uid() or friend_id = auth.uid());
revoke insert, update, delete on public.friendships from authenticated, anon;

-- Send a request by code. If they already asked you, this accepts it.
create or replace function public.add_friend(p_code text)
returns text language plpgsql security definer set search_path = public as $$
declare v_other uuid; v_code text := upper(regexp_replace(coalesce(p_code, ''), '[^0-9A-Za-z]', '', 'g'));
begin
  select id into v_other from profiles where friend_code = v_code;
  if v_other is null then return 'not_found'; end if;
  if v_other = auth.uid() then return 'self'; end if;
  if exists (select 1 from friendships where accepted and
             ((user_id = auth.uid() and friend_id = v_other) or (user_id = v_other and friend_id = auth.uid()))) then
    return 'already';
  end if;
  update friendships set accepted = true where user_id = v_other and friend_id = auth.uid();
  if found then return 'accepted'; end if;
  insert into friendships (user_id, friend_id) values (auth.uid(), v_other) on conflict do nothing;
  return 'requested';
end $$;

-- Accept or decline a request someone sent you.
create or replace function public.respond_friend(p_user uuid, p_accept boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_accept then
    update friendships set accepted = true where user_id = p_user and friend_id = auth.uid();
  else
    delete from friendships where user_id = p_user and friend_id = auth.uid() and not accepted;
  end if;
end $$;

-- Unfriend, or cancel a request you sent.
create or replace function public.remove_friend(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  delete from friendships
   where (user_id = auth.uid() and friend_id = p_user) or (user_id = p_user and friend_id = auth.uid() and accepted);
end $$;

-- Your friends and pending requests. Names only (real name only if they opted in).
create or replace function public.my_friends()
returns table (user_id uuid, display_name text, avatar_hue smallint, status text)
language sql stable security definer set search_path = public as $$
  select p.id,
         case when p.show_real_name and p.real_name is not null then p.real_name else p.display_name end,
         p.avatar_hue,
         case when f.accepted then 'friend' when f.user_id = auth.uid() then 'outgoing' else 'incoming' end
    from friendships f
    join profiles p on p.id = case when f.user_id = auth.uid() then f.friend_id else f.user_id end
   where auth.uid() in (f.user_id, f.friend_id)
   order by 4, 2;
$$;

-- ── friends leaderboard (this week), consistent tie-break ───────────
create or replace function public.leaderboard_friends()
returns table (rank bigint, user_id uuid, display_name text, avatar_hue smallint, xp int,
               sessions int, streak int, badges int, verified boolean)
language sql stable security definer set search_path = public as $$
  with wk as (select date_trunc('week', now() at time zone 'utc') at time zone 'utc' as start),
  circle as (
    select auth.uid() as id
    union select case when f.user_id = auth.uid() then f.friend_id else f.user_id end
      from friendships f where f.accepted and auth.uid() in (f.user_id, f.friend_id)
  ), agg as (
    select l.user_id, sum(l.amount) filter (where l.verified) as xp, bool_and(l.verified) as verified,
           max(l.created_at) as last_at
      from xp_ledger l, wk where l.user_id in (select id from circle) and l.created_at >= wk.start
     group by l.user_id
  ), runs as (
    select sp.user_id, count(*) as sessions from session_participants sp, wk
     where sp.user_id in (select id from circle) and sp.finished_at >= wk.start and sp.completed_pct > 0
     group by sp.user_id
  )
  select rank() over (order by coalesce(a.xp, 0) desc, coalesce(r.sessions, 0) desc, a.last_at asc nulls last),
         p.id, case when p.show_real_name and p.real_name is not null then p.real_name else p.display_name end,
         p.avatar_hue, coalesce(a.xp, 0)::int, coalesce(r.sessions, 0)::int,
         case when s.last_active_date >= (now() at time zone 'utc')::date - 2 then s.current_days else 0 end,
         (select count(*) from user_badges ub where ub.user_id = p.id)::int,
         coalesce(a.verified, true)
    from profiles p join circle c on c.id = p.id
    left join agg a on a.user_id = p.id left join runs r on r.user_id = p.id left join streaks s on s.user_id = p.id
   where p.id = auth.uid() or (p.on_leaderboard and p.visibility in ('public', 'friends'));
$$;

-- ── weekly challenge: goal, your progress, aggregate counts ─────────
create or replace function public.weekly_challenge()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  c challenges; v_start timestamptz := date_trunc('week', now() at time zone 'utc') at time zone 'utc';
  v_mine int; v_reached int; v_active int;
begin
  c := ensure_weekly_challenge();
  with per as (
    select u.id,
           case c.kind
             when 'sessions' then (select count(*) from session_participants sp
                                    where sp.user_id = u.id and sp.finished_at >= v_start and sp.completed_pct > 0)
             when 'minutes'  then (select coalesce(sum((l.detail ->> 'seconds')::int), 0) / 60 from xp_ledger l
                                    where l.user_id = u.id and l.reason = 'step' and l.created_at >= v_start)
             else (select coalesce(sum(l.amount) filter (where l.verified), 0) from xp_ledger l
                    where l.user_id = u.id and l.created_at >= v_start)
           end as progress
      from (select distinct user_id as id from xp_ledger where created_at >= v_start
            union select auth.uid()) u
  )
  select coalesce(max(progress) filter (where id = auth.uid()), 0),
         count(*) filter (where progress >= c.target),
         count(*) filter (where progress > 0)
    into v_mine, v_reached, v_active from per;
  return jsonb_build_object('kind', c.kind, 'target', c.target, 'weekStart', c.week_start,
    'progress', least(v_mine, c.target), 'reached', v_reached, 'active', v_active);
end $$;

-- ── your history ────────────────────────────────────────────────────
create or replace function public.my_history(p_limit int default 20)
returns table (session_id uuid, workout_title text, mode session_mode, finished_at timestamptz,
               xp int, completed_pct numeric, verified boolean, power_up power_up)
language sql stable security definer set search_path = public as $$
  select sp.session_id, coalesce(w.title, ''), s.mode, sp.finished_at, coalesce(sp.xp_awarded, 0),
         coalesce(sp.completed_pct, 0), coalesce(sp.verified, true), sp.power_up
    from session_participants sp join sessions s on s.id = sp.session_id
    left join workouts w on w.id = s.workout_id
   where sp.user_id = auth.uid() and sp.finished_at is not null
   order by sp.finished_at desc limit least(greatest(p_limit, 1), 100);
$$;

revoke execute on function public.add_friend(text), public.respond_friend(uuid, boolean), public.remove_friend(uuid),
  public.my_friends(), public.weekly_challenge(), public.my_history(int) from public, anon;
grant execute on function public.add_friend(text), public.respond_friend(uuid, boolean), public.remove_friend(uuid),
  public.my_friends(), public.weekly_challenge(), public.my_history(int), public.leaderboard_friends() to authenticated;
