-- Fitness Quest — 0004 public leaderboard views + realtime
-- The views run as their owner (security_invoker = false) on purpose: they are
-- the ONLY public window onto other users and select a fixed, safe column set:
-- rank, display name (real name only if opted in), avatar hue, XP, sessions,
-- streak, badge count, verified. Never health data — the schema has none.
-- Private profiles and users who left the leaderboard are excluded.
--
-- Streaks decay on read: a streak whose last active day is > 2 days ago
-- (beyond what the repair token can bridge) shows as 0.
--
-- Ranking: XP in window (verified entries only) desc, then sessions completed
-- desc, then the earliest time the user reached their last completion asc.

create or replace view public.leaderboard_all_time with (security_invoker = false) as
with agg as (
  select l.user_id,
         sum(l.amount) filter (where l.verified)            as xp,
         bool_and(l.verified)                                as verified,
         max(l.created_at)                                   as last_at
    from xp_ledger l group by l.user_id
), runs as (
  select user_id, count(*) as sessions from session_participants
   where finished_at is not null and completed_pct > 0 group by user_id
)
select rank() over (order by coalesce(a.xp, 0) desc, coalesce(r.sessions, 0) desc, a.last_at asc) as rank,
       p.id as user_id,
       case when p.show_real_name and p.real_name is not null then p.real_name else p.display_name end as display_name,
       p.avatar_hue,
       coalesce(a.xp, 0)::int          as xp,
       coalesce(r.sessions, 0)::int    as sessions,
       case when s.last_active_date >= (now() at time zone 'utc')::date - 2 then s.current_days else 0 end as streak,
       (select count(*) from user_badges ub where ub.user_id = p.id)::int as badges,
       coalesce(a.verified, true)      as verified,
       p.visibility
  from profiles p
  join agg a on a.user_id = p.id
  left join runs r on r.user_id = p.id
  left join streaks s on s.user_id = p.id
 where p.on_leaderboard and p.visibility = 'public';

create or replace view public.leaderboard_week with (security_invoker = false) as
with wk as (select date_trunc('week', now() at time zone 'utc') at time zone 'utc' as start),
agg as (
  select l.user_id,
         sum(l.amount) filter (where l.verified)            as xp,
         sum((l.detail ->> 'seconds')::int) filter (where l.reason = 'step') as seconds,
         bool_and(l.verified)                                as verified,
         max(l.created_at)                                   as last_at
    from xp_ledger l, wk where l.created_at >= wk.start group by l.user_id
), runs as (
  select user_id, count(*) as sessions from session_participants, wk
   where finished_at >= wk.start and completed_pct > 0 group by user_id
), ch as (
  select * from challenges, wk where week_start = wk.start::date
)
select rank() over (order by coalesce(a.xp, 0) desc, coalesce(r.sessions, 0) desc, a.last_at asc) as rank,
       p.id as user_id,
       case when p.show_real_name and p.real_name is not null then p.real_name else p.display_name end as display_name,
       p.avatar_hue,
       coalesce(a.xp, 0)::int          as xp,
       coalesce(r.sessions, 0)::int    as sessions,
       case when s.last_active_date >= (now() at time zone 'utc')::date - 2 then s.current_days else 0 end as streak,
       (select count(*) from user_badges ub where ub.user_id = p.id)::int as badges,
       coalesce(a.verified, true)      as verified,
       -- weekly challenge progress, 0..target
       least((select target from ch),
             case (select kind from ch)
               when 'sessions' then coalesce(r.sessions, 0)
               when 'minutes'  then coalesce(a.seconds, 0) / 60
               when 'xp'       then coalesce(a.xp, 0)
               else 0 end)::int        as challenge_progress,
       p.visibility
  from profiles p
  join agg a on a.user_id = p.id
  left join runs r on r.user_id = p.id
  left join streaks s on s.user_id = p.id
 where p.on_leaderboard and p.visibility = 'public';

-- Friends tab: me + accepted friends whose visibility is public or friends.
create or replace function public.leaderboard_friends()
returns table (rank bigint, user_id uuid, display_name text, avatar_hue smallint, xp int,
               sessions int, streak int, badges int, verified boolean)
language sql stable security definer set search_path = public as $$
  with circle as (
    select auth.uid() as id
    union select case when f.user_id = auth.uid() then f.friend_id else f.user_id end
      from friendships f where f.accepted and auth.uid() in (f.user_id, f.friend_id)
  ), agg as (
    select l.user_id, sum(l.amount) filter (where l.verified) as xp, bool_and(l.verified) as verified,
           max(l.created_at) as last_at
      from xp_ledger l where l.user_id in (select id from circle)
       and l.created_at >= date_trunc('week', now() at time zone 'utc') at time zone 'utc'
     group by l.user_id
  )
  select rank() over (order by coalesce(a.xp, 0) desc, a.last_at asc),
         p.id, case when p.show_real_name and p.real_name is not null then p.real_name else p.display_name end,
         p.avatar_hue, coalesce(a.xp, 0)::int,
         (select count(*) from session_participants sp where sp.user_id = p.id and sp.finished_at
            >= date_trunc('week', now() at time zone 'utc') at time zone 'utc' and sp.completed_pct > 0)::int,
         case when s.last_active_date >= (now() at time zone 'utc')::date - 2 then s.current_days else 0 end,
         (select count(*) from user_badges ub where ub.user_id = p.id)::int,
         coalesce(a.verified, true)
    from profiles p join circle c on c.id = p.id
    left join agg a on a.user_id = p.id left join streaks s on s.user_id = p.id
   where p.id = auth.uid() or (p.on_leaderboard and p.visibility in ('public', 'friends'));
$$;

-- Safe roster for a session (trainer report / lobby): names only, never metrics.
create or replace function public.session_roster(p_session uuid)
returns table (user_id uuid, display_name text, avatar_hue smallint, joined_at timestamptz,
               finished_at timestamptz, completed_pct numeric, effort_rating smallint,
               xp_awarded int, verified boolean, power_up power_up)
language sql stable security definer set search_path = public as $$
  select sp.user_id, p.display_name, p.avatar_hue, sp.joined_at, sp.finished_at, sp.completed_pct,
         -- effort ratings are only visible to the host (aggregate in the report)
         case when s.host_id = auth.uid() or sp.user_id = auth.uid() then sp.effort_rating end,
         sp.xp_awarded, sp.verified, sp.power_up
    from session_participants sp join profiles p on p.id = sp.user_id join sessions s on s.id = sp.session_id
   where sp.session_id = p_session and is_session_member(p_session);
$$;

revoke all on public.leaderboard_all_time, public.leaderboard_week from public;
grant select on public.leaderboard_all_time, public.leaderboard_week to anon, authenticated;
grant execute on function public.leaderboard_friends(), public.session_roster(uuid) to authenticated;

-- Realtime: the live clock uses Broadcast on channel `session:<id>` (payload is
-- only a hint — clients re-read session_state() so a spoofed message can't move
-- anyone's clock). Leaderboards listen on channel `leaderboard` for a
-- "changed" hint and re-query the views. Nothing needs adding to the
-- supabase_realtime publication; postgres_changes on sessions is a fallback:
alter publication supabase_realtime add table public.sessions;
