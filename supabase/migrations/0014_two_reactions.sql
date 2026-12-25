-- Fitness Quest — 0014 two quick reactions: clap and sad (D-97)
-- Same function as 0012, only the allowed reaction list changes.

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
    if p_body not in ('👏', '😢') then return 'invalid'; end if;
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
