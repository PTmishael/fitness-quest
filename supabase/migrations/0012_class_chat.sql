-- Fitness Quest — 0012 class chat and quick reactions (D-77)
--
-- * Only people in the class (host + athletes who joined) can read or send.
-- * No client reads or writes the table directly: send_chat() checks
--   membership, the class being open, chat on, not muted, length and a
--   per-person rate limit; list_chat() returns names and avatar colours only.
-- * The coach can turn text chat off for the class and mute one person.
-- * Messages are deleted when the class ends, and with the sender's account.
-- * Live updates use a Realtime channel per class ("chat:<session id>"): a
--   broadcast there is only a hint to re-read list_chat(), so a spoofed hint
--   shows nothing.

alter table public.sessions add column chat_enabled boolean not null default true;
alter table public.session_participants add column chat_muted boolean not null default false;

create table public.session_messages (
  id          bigint generated always as identity primary key,
  session_id  uuid not null references public.sessions (id) on delete cascade,
  user_id     uuid not null references public.profiles (id) on delete cascade,
  kind        text not null check (kind in ('text', 'reaction')),
  body        text not null check (char_length(body) between 1 and 140),
  created_at  timestamptz not null default now()
);
create index session_messages_session_idx on public.session_messages (session_id, id);
create index session_messages_user_idx on public.session_messages (user_id, session_id, kind, created_at);

alter table public.session_messages enable row level security;
-- no policies: functions below are the only way in
revoke all on public.session_messages from anon, authenticated;

-- 0009 limited which participant columns clients can read; chat_muted stays hidden too.

-- ── send ──
create or replace function public.send_chat(p_session uuid, p_kind text, p_body text)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_s sessions;
  v_part session_participants;
  v_body text;
  v_last timestamptz;
  v_gap interval;
begin
  if v_uid is null then return 'closed'; end if;
  select * into v_s from sessions where id = p_session;
  if not found or v_s.mode <> 'class' or v_s.status not in ('lobby', 'live', 'paused') then return 'closed'; end if;
  select * into v_part from session_participants where session_id = p_session and user_id = v_uid;
  if v_s.host_id <> v_uid and v_part.user_id is null then return 'closed'; end if;

  if p_kind = 'reaction' then
    if p_body not in ('💪', '🔥', '👏', '⚡') then return 'invalid'; end if;
    v_body := p_body;
  elsif p_kind = 'text' then
    v_body := btrim(regexp_replace(
      regexp_replace(coalesce(p_body, ''), '[\u0001-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069]', ' ', 'g'),
      '\s+', ' ', 'g'));
    if v_body = '' or char_length(v_body) > 140 then return 'invalid'; end if;
  else
    return 'invalid';
  end if;

  if coalesce(v_part.chat_muted, false) then return 'muted'; end if;
  if p_kind = 'text' and not v_s.chat_enabled then return 'off'; end if;

  -- one sender at a time per class, so the rate limit cannot be raced
  perform pg_advisory_xact_lock(hashtext(p_session::text), hashtext(v_uid::text));
  select max(created_at) into v_last from session_messages
   where session_id = p_session and user_id = v_uid and kind = p_kind;
  v_gap := case when p_kind = 'text' then interval '2 seconds' else interval '700 milliseconds' end;
  if v_last is not null and clock_timestamp() - v_last < v_gap then
    return 'too_fast';
  end if;

  insert into session_messages (session_id, user_id, kind, body, created_at)
  values (p_session, v_uid, p_kind, v_body, clock_timestamp());
  return 'ok';
end $$;

-- ── read ── after = 0 → the last 40; otherwise up to 100 newer than that id
create or replace function public.list_chat(p_session uuid, p_after bigint default 0)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_s sessions;
  v_part session_participants;
  v_is_host boolean;
begin
  select * into v_s from sessions where id = p_session;
  if not found or v_s.mode <> 'class' or v_uid is null then return null; end if;
  select * into v_part from session_participants where session_id = p_session and user_id = v_uid;
  v_is_host := v_s.host_id = v_uid;
  if not v_is_host and v_part.user_id is null then return null; end if;

  return jsonb_build_object(
    'enabled', v_s.chat_enabled,
    'muted', coalesce(v_part.chat_muted, false),
    'isHost', v_is_host,
    'mutedIds', case when v_is_host then coalesce((
        select jsonb_agg(user_id) from session_participants where session_id = p_session and chat_muted), '[]'::jsonb)
      else '[]'::jsonb end,
    'messages', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'kind', m.kind, 'body', m.body,
               'at', (extract(epoch from m.created_at) * 1000)::bigint,
               'userId', m.user_id, 'displayName', p.display_name, 'avatarHue', p.avatar_hue,
               'isHost', m.user_id = v_s.host_id, 'mine', m.user_id = v_uid) order by m.id)
        from (
          select * from session_messages
           where session_id = p_session and p_after > 0 and id > p_after
           order by id limit 100
        ) m join profiles p on p.id = m.user_id
      ), (
      select jsonb_agg(jsonb_build_object(
               'id', m.id, 'kind', m.kind, 'body', m.body,
               'at', (extract(epoch from m.created_at) * 1000)::bigint,
               'userId', m.user_id, 'displayName', p.display_name, 'avatarHue', p.avatar_hue,
               'isHost', m.user_id = v_s.host_id, 'mine', m.user_id = v_uid) order by m.id)
        from (
          select * from session_messages
           where session_id = p_session and p_after <= 0
           order by id desc limit 40
        ) m join profiles p on p.id = m.user_id
      ), '[]'::jsonb)
  );
end $$;

-- ── coach controls ──
create or replace function public.set_chat_enabled(p_session uuid, p_enabled boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  update sessions set chat_enabled = p_enabled where id = p_session and host_id = auth.uid();
  if not found then raise exception 'host only' using errcode = '42501'; end if;
end $$;

create or replace function public.set_chat_muted(p_session uuid, p_user uuid, p_muted boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from sessions where id = p_session and host_id = auth.uid()) then
    raise exception 'host only' using errcode = '42501';
  end if;
  update session_participants set chat_muted = p_muted where session_id = p_session and user_id = p_user;
  if not found then raise exception 'not in this class'; end if;
end $$;

-- ── messages vanish when the class ends ──
create or replace function public.clear_chat_on_end()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  delete from session_messages where session_id = new.id;
  return new;
end $$;
create trigger sessions_clear_chat after update of status on public.sessions
  for each row when (new.status = 'ended' and old.status is distinct from 'ended')
  execute function public.clear_chat_on_end();

revoke execute on function public.send_chat(uuid, text, text), public.list_chat(uuid, bigint),
  public.set_chat_enabled(uuid, boolean), public.set_chat_muted(uuid, uuid, boolean),
  public.clear_chat_on_end() from public, anon;
grant execute on function public.send_chat(uuid, text, text), public.list_chat(uuid, bigint),
  public.set_chat_enabled(uuid, boolean), public.set_chat_muted(uuid, uuid, boolean) to authenticated;
revoke execute on function public.clear_chat_on_end() from authenticated;
