-- Fitness Quest — 0011 fixes from Supabase's database advisors
--
-- 1. Signed-out callers (the `anon` role) can no longer run any function except
--    peek_session(). Supabase grants EXECUTE on every new function to anon,
--    and every function also gets EXECUTE for PUBLIC, so the earlier
--    "revoke … from public" lines did not remove it. Guests are not anon: they
--    use anonymous sign-in, which runs as `authenticated`.
-- 2. Trigger functions are not callable through the API by anyone.
-- 3. Every function has a fixed search_path.
-- 4. RLS policies call auth.uid() once per query instead of once per row.
-- 5. Foreign keys that leaderboards, reports and deletes join on get indexes.

-- 1 ─ anon may only check a join code
revoke execute on all functions in schema public from public, anon;
grant execute on function public.peek_session(text) to anon, authenticated;
-- …and functions added later are not anon-callable by default either.
alter default privileges in schema public revoke execute on functions from public, anon;

-- 2 ─ trigger functions
revoke execute on function public.handle_new_user(), public.touch_updated_at(),
  public.set_friend_code() from authenticated;

-- 3 ─ fixed search_path (sha256/encode live in pg_catalog, which is always searched)
alter function public.touch_updated_at() set search_path = public;
alter function public.session_position_ms(public.sessions) set search_path = public;
alter function public.timeline_index_at(jsonb, integer) set search_path = public;
alter function public.check_publishable() set search_path = public;
alter function public.friend_code_for(uuid) set search_path = public;
alter function public.set_friend_code() set search_path = public;
alter function public.session_finish_position_ms(public.sessions) set search_path = public;

-- 4 ─ auth.uid() → (select auth.uid()) in every policy, so Postgres evaluates it once
do $$
declare p record; v_using text; v_check text; v_sql text;
begin
  for p in
    select pol.polname, c.relname,
           pg_get_expr(pol.polqual, pol.polrelid) as qual,
           pg_get_expr(pol.polwithcheck, pol.polrelid) as wcheck
      from pg_policy pol join pg_class c on c.oid = pol.polrelid
      join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public'
  loop
    v_using := replace(p.qual, 'auth.uid()', '( SELECT auth.uid() AS uid)');
    v_check := replace(p.wcheck, 'auth.uid()', '( SELECT auth.uid() AS uid)');
    -- skip policies already in the select form (or without auth.uid())
    v_using := case when p.qual like '%SELECT auth.uid()%' then p.qual else v_using end;
    v_check := case when p.wcheck like '%SELECT auth.uid()%' then p.wcheck else v_check end;
    if v_using is distinct from p.qual or v_check is distinct from p.wcheck then
      v_sql := format('alter policy %I on public.%I', p.polname, p.relname);
      if p.qual is not null then v_sql := v_sql || format(' using (%s)', v_using); end if;
      if p.wcheck is not null then v_sql := v_sql || format(' with check (%s)', v_check); end if;
      execute v_sql;
    end if;
  end loop;
end $$;

-- 5 ─ indexes for foreign keys
create index if not exists friendships_friend_idx on public.friendships (friend_id);
create index if not exists session_events_user_idx on public.session_events (user_id);
create index if not exists sessions_host_idx on public.sessions (host_id);
create index if not exists sessions_workout_idx on public.sessions (workout_id);
create index if not exists user_badges_badge_idx on public.user_badges (badge_code);
create index if not exists user_badges_session_idx on public.user_badges (session_id);
create index if not exists xp_ledger_session_idx on public.xp_ledger (session_id);
