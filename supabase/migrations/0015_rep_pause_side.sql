-- Fitness Quest — 0015 pause between reps and one-sided moves (D-99, D-101)
-- tempo may carry "rest": whole seconds standing tall between reps (0–10).
-- side: which leg for a one-sided move like a reverse lunge (null = both / alternate).

alter table public.workout_steps drop constraint workout_steps_tempo_valid;
alter table public.workout_steps add constraint workout_steps_tempo_valid check (
  tempo is null or (
    jsonb_typeof(tempo) = 'object'
    and jsonb_typeof(tempo -> 'down') = 'number' and jsonb_typeof(tempo -> 'hold') = 'number' and jsonb_typeof(tempo -> 'up') = 'number'
    and (tempo ->> 'down')::numeric in (1,2,3,4,5,6,7,8,9,10)
    and (tempo ->> 'hold')::numeric in (0,1,2,3,4,5,6,7,8,9,10)
    and (tempo ->> 'up')::numeric in (1,2,3,4,5,6,7,8,9,10)
    and (not tempo ? 'rest' or (jsonb_typeof(tempo -> 'rest') = 'number' and (tempo ->> 'rest')::numeric in (0,1,2,3,4,5,6,7,8,9,10)))
    and tempo - 'down' - 'hold' - 'up' - 'rest' = '{}'::jsonb
  )
);

alter table public.workout_steps add column side text check (side in ('left', 'right'));

-- Same as 0013, plus 'side' on each item.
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
          'gameRule', st.game_rule, 'tempo', st.tempo, 'side', st.side, 'startMs', v_start);
        v_idx := v_idx + 1; v_start := v_start + st.duration_seconds * 1000;
        -- inter-step rest: between steps, not after the very last step of the block
        if b.rest_between_steps_seconds > 0 and not (v_round = b.rounds and v_k = v_n) then
          v_items := v_items || jsonb_build_object(
            'index', v_idx, 'blockIndex', b.position, 'blockKind', b.kind, 'blockTitle', b.title,
            'framing', b.game_framing, 'round', v_round, 'rounds', b.rounds, 'stepId', null,
            'name', 'Rest', 'emoji', null, 'mediaUrl', null, 'type', 'rest',
            'durationS', b.rest_between_steps_seconds, 'targetReps', null, 'intensity', 'easy',
            'highImpact', false, 'cue', '', 'safety', '', 'alt', null, 'equipment', '[]'::jsonb,
            'gameRule', null, 'tempo', null, 'side', null, 'startMs', v_start, 'autoRest', true);
          v_idx := v_idx + 1; v_start := v_start + b.rest_between_steps_seconds * 1000;
        end if;
      end loop;
    end loop;
  end loop;
  return v_items;
end $$;

-- Same as 0013, plus the side column (never on a rest).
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
        intensity, is_high_impact, coaching_cue, safety_note, low_impact_alternative, equipment, game_rule, tempo, side)
      values ((s ->> 'id')::uuid, (b ->> 'id')::uuid, spos, s ->> 'name', s ->> 'mediaUrl', s ->> 'emoji',
        (s ->> 'type')::step_type, (s ->> 'durationSeconds')::int, (s ->> 'targetReps')::int,
        (s ->> 'intensity')::intensity, coalesce((s ->> 'isHighImpact')::boolean, false),
        coalesce(s ->> 'coachingCue', ''), coalesce(s ->> 'safetyNote', ''), s ->> 'lowImpactAlternative',
        coalesce(array(select jsonb_array_elements_text(coalesce(s -> 'equipment', '[]'))), '{}'), s ->> 'gameRule',
        case when (s ->> 'type') = 'rest' then null else nullif(s -> 'tempo', 'null'::jsonb) end,
        case when (s ->> 'type') = 'rest' or (s ->> 'side') not in ('left', 'right') then null else s ->> 'side' end);
    end loop;
  end loop;
  return v_updated;
end $$;
