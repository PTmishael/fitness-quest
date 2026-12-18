-- Fitness Quest — 0005 builder support
-- save_workout(): replaces a workout's blocks and steps from one JSON document
-- in a single transaction. SECURITY INVOKER on purpose: RLS (owner-only
-- policies from 0002) decides whether the caller may write, so this adds
-- atomicity, not privilege. Document shape = the builder's Workout type.

create or replace function public.save_workout(p_id uuid, p_doc jsonb)
returns timestamptz language plpgsql security invoker set search_path = public as $$
declare
  v_updated timestamptz;
  b jsonb; bpos bigint; s jsonb; spos bigint;
begin
  update workouts
     set title = p_doc ->> 'title',
         description = coalesce(p_doc ->> 'description', ''),
         target_seconds = coalesce((p_doc ->> 'targetSeconds')::int, 3000)
   where id = p_id
  returning updated_at into v_updated;
  if not found then raise exception 'workout not found or not yours' using errcode = '42501'; end if;

  delete from workout_blocks where workout_id = p_id;   -- cascades to steps
  for b, bpos in select e, o - 1 from jsonb_array_elements(coalesce(p_doc -> 'blocks', '[]')) with ordinality as t(e, o) loop
    insert into workout_blocks (id, workout_id, position, kind, title, game_framing, rounds, rest_between_steps_seconds)
    values ((b ->> 'id')::uuid, p_id, bpos, (b ->> 'kind')::block_kind, coalesce(b ->> 'title', ''),
            coalesce(b ->> 'gameFraming', ''), coalesce((b ->> 'rounds')::int, 1),
            coalesce((b ->> 'restBetweenStepsSeconds')::int, 0));
    for s, spos in select e, o - 1 from jsonb_array_elements(coalesce(b -> 'steps', '[]')) with ordinality as t(e, o) loop
      insert into workout_steps (id, block_id, position, name, media_url, emoji, type, duration_seconds, target_reps,
        intensity, is_high_impact, coaching_cue, safety_note, low_impact_alternative, equipment, game_rule)
      values ((s ->> 'id')::uuid, (b ->> 'id')::uuid, spos, s ->> 'name', s ->> 'mediaUrl', s ->> 'emoji',
        (s ->> 'type')::step_type, (s ->> 'durationSeconds')::int, (s ->> 'targetReps')::int,
        (s ->> 'intensity')::intensity, coalesce((s ->> 'isHighImpact')::boolean, false),
        coalesce(s ->> 'coachingCue', ''), coalesce(s ->> 'safetyNote', ''), s ->> 'lowImpactAlternative',
        coalesce(array(select jsonb_array_elements_text(coalesce(s -> 'equipment', '[]'))), '{}'), s ->> 'gameRule');
    end loop;
  end loop;
  return v_updated;
end $$;
grant execute on function public.save_workout(uuid, jsonb) to authenticated;

-- Publishing requires at least one step (high-impact alternatives are already
-- enforced by the high_impact_needs_alternative CHECK on workout_steps).
create or replace function public.check_publishable() returns trigger
language plpgsql as $$
begin
  if new.status = 'published' and old.status is distinct from 'published' then
    if not exists (select 1 from workout_steps st join workout_blocks b on b.id = st.block_id
                   where b.workout_id = new.id) then
      raise exception 'cannot publish an empty workout' using errcode = '22023';
    end if;
    new.published_at := coalesce(new.published_at, now());
  end if;
  return new;
end $$;
create trigger workouts_publishable before update of status on public.workouts
  for each row execute function public.check_publishable();
