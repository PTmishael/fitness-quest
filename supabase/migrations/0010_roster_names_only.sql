-- Fitness Quest — 0010 roster returns names only
-- session_roster() (0004) also returned each classmate's XP, completion, power-up
-- and — to the host — individual effort ratings, to every member of a class.
-- That contradicted D-53/D-69: classmates can't see each other's runs, and the
-- host sees effort only as the class average (class_effort()). The app only
-- needs who is in the class, so the roster is now names and avatar colours only.
-- Hosts read per-person results (never effort) from session_participants (0009 RLS).

drop function if exists public.session_roster(uuid);
create function public.session_roster(p_session uuid)
returns table (user_id uuid, display_name text, avatar_hue smallint)
language sql stable security definer set search_path = public as $$
  select sp.user_id, p.display_name, p.avatar_hue
    from session_participants sp join profiles p on p.id = sp.user_id
   where sp.session_id = p_session and is_session_member(p_session)
   order by sp.joined_at;
$$;
revoke execute on function public.session_roster(uuid) from public, anon;
grant execute on function public.session_roster(uuid) to authenticated;
