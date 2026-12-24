# Fitness Quest — architecture note

## Shape

One Next.js 16 (App Router, TypeScript, Tailwind v4) app serves both the coach dashboard and the athlete mobile web app (PWA). It has two data backends behind one interface:

```
 Browser (RSC + small client islands)
   │  server actions / route handlers only — no direct DB calls from UI code
   ▼
 src/lib/server/backend.ts  ── interface Backend
   ├── supabase/backend.ts  → Supabase Auth + Postgres (RLS) + RPC to SECURITY DEFINER fns
   └── mock/backend.ts      → in-memory store in the Next.js server process ("Demo mode")
```

- **Demo mode** turns on automatically when `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` are missing. The store lives in the **server** process, not the browser, so two browser windows share one "database". That's how "join from a second window" works without Supabase. A "Demo" chip is always visible in the header.
- **Shared domain code** in `src/lib/` has no I/O: `timeline.ts` flattens a workout, `scoring.ts` holds the XP rules, `template.ts` is the bilingual 50:00 template, and `seed.ts` holds the seed data. The SQL functions mirror `timeline.ts` and `scoring.ts`, and a test checks that they agree (see below).

## The server clock (live sync)

A session stores a **frozen timeline** (a JSON copy of the workout at open time) and a clock:

```
position_ms = clock_offset_ms + (clock_running ? now() - clock_anchor_at : 0)
```

- Pause folds elapsed time into `clock_offset_ms`. Resume re-anchors the clock. Skip sets `clock_offset_ms` to the start of the next step or block and logs `skip_*` events.
- Clients get `{positionMs, running, serverNow}` from `session_state()`. They estimate their skew against `serverNow`, then tick locally between updates. A late joiner just reads the current position, so they land mid-step correctly.
- Supabase Realtime **Broadcast** on `session:<id>` carries a hint ("state changed"). Clients re-read `session_state()` when they get one, so a spoofed broadcast can't move anyone's clock. There's also a periodic resync. In Demo mode the same contract runs over a server-sent-events route (`/api/sessions/[id]/stream`) fed by an in-process bus.

## Scoring and anti-cheat

- XP is computed only in `finalize_participant()` (SQL) or `scoreRun()` (Demo mode, server-side). The client never sends XP or step durations.
- A step counts as "completed" only if **the server clock** passed its end, it started after the participant joined, it isn't a rest, and it wasn't skipped. Ending early (for example at 20:00) therefore awards exact partial XP. The DB test checks this case: 1,295 XP.
- Bonuses (block, team boost) are capped at the run's credited work seconds, so stacking tiny blocks or tiny sessions can't beat ordinary training.
- Checks: the session must come from a published workout. Credited seconds can't exceed wall-clock time since joining, and verified runs that overlap in time can't together credit more work than the time they span (no parallel sessions). Rep counts above 2 per second, or above 3× the target, mark the run `verified = false`. Unverified XP is shown but **not ranked**.
- `xp_ledger`, `streaks` and `user_badges` have no insert, update or delete grants for API roles. Only the SECURITY DEFINER functions write to them.

## Privacy

- Clients can only read their own `profiles` row. Other users are visible only through `leaderboard_all_time`, `leaderboard_week`, `leaderboard_friends()` and `session_roster()`. These expose a fixed column set: name (real name only when opted in), avatar hue, XP, sessions, streak, badge count and verified.
- The schema has **no** health or body columns at all.
- Classmates can't read each other's runs: participant rows and events are visible only to their owner and the host. Effort ratings are not readable by any client; athletes get their own through `my_effort()`, hosts only the class average through `class_effort()`.
- Private profiles and people who opted out never appear on boards. `delete_my_account()` deletes the auth user, and the delete cascades to remove every ledger and leaderboard row.

## Data model (supabase/migrations)

| File | Contents |
|---|---|
| `0001_core_schema.sql` | enums; `profiles`, `friendships`, `workouts`, `workout_blocks`, `workout_steps`, `sessions`, `session_participants`, `session_events`, `xp_ledger`, `badges`, `user_badges`, `streaks`, `challenges` |
| `0002_rls.sql` | RLS on every table; revoke-then-grant column privileges |
| `0003_trusted_functions.sql` | `handle_new_user`, `build_timeline`, `session_position_ms`, `session_state`, `peek_session`, `open_session`, `join_session`, `control_session`, `choose_power_up`, `finalize_participant`, `complete_session`, `ensure_weekly_challenge`, `delete_my_account` |
| `0004_leaderboard_views_realtime.sql` | safe leaderboard views/functions, roster, realtime publication |
| `0005_builder.sql` | `save_workout()` (atomic, SECURITY INVOKER) and the publish guard trigger |
| `0006_scoring_ui.sql` | `choose_power_up()` with server-checked timing, team-boost count in `session_state()`, effort rating on finished runs only |
| `0007_community.sql` | friend codes; friendships writable only through `add_friend` / `respond_friend` / `remove_friend`; `my_friends()`, `leaderboard_friends()` (redefined), `weekly_challenge()` (counts only), `my_history()` |
| `0008_finish_grace.sql` | `session_finish_position_ms()`: an end within 1.5 s of the total counts as the natural finish (used by `control_session` and `finalize_participant`) |
| `0009_hardening.sql` | bonus caps and the cross-run overlap check in `finalize_participant`; trainer-only workout inserts; participant rows and events readable only by their owner and the host; `my_effort()` / `class_effort()`; least-privilege grants |
| `0010_roster_names_only.sql` | `session_roster()` returns names and avatar colours only, not classmates' effort, XP or power-ups |
| `0011_supabase_advisors.sql` | fixes from Supabase's advisors: signed-out callers can run only `peek_session()`, trigger functions aren't callable, fixed `search_path` everywhere, RLS policies evaluate `auth.uid()` once per query, indexes on foreign keys |
| `0012_class_chat.sql` | class chat and quick reactions: `session_messages` (no direct client access), `send_chat()` checks membership, chat on/muted, 140 characters and a per-person rate limit; `list_chat()`; coach-only `set_chat_enabled()` / `set_chat_muted()`; messages are deleted when the class ends |
| `0013_beat_tempo.sql` | beat game: `workout_steps.tempo` (whole seconds down · pause · up, checked), `save_workout()` and `build_timeline()` carry it into the frozen timeline |
| `../seed.sql` | **generated** from `src/lib/seed.ts` (`npm run seed:gen`) |

`supabase/test/run.sh` (`npm run db:test`) applies a small Supabase stub, all migrations, the seed, and `10_scenarios.sql` to a throwaway local Postgres. It asserts partial XP, idempotent completion, RLS denials, rep-sanity flagging, host skip and pause, and that account deletion removes leaderboard rows.

## Builder

`src/components/coach/Builder.tsx` holds the whole workout in client state and autosaves the full document through `saveWorkoutAction`. That action checks the user is a coach, then calls `sanitizeWorkout` (`src/lib/validate.ts`), then `backend.saveWorkout`. Pure helpers with no I/O:
- `validate.ts`: limits, publish issues, server-side cleaning
- `balance.ts`: auto-balance rest
- `signals.ts`: work / prepare / rest / cool-down colour rules, shared with the player
- `timeline.ts`: durations and the flattened timeline

The simulator and the live player both render `PlayerFrame`.

## Session player

`src/components/player/SessionPlayer.tsx` serves the athlete (`/play/[id]`), the coach (`/coach/class/[id]`) and TV mode (`?mode=tv`). Its parts:
- `useSessionClock`: server state, clock offset, live hints, resync every 10 s
- a 100 ms tick that works out the current position and passes the time just elapsed to `cuesBetween()` (`src/lib/cueplan.ts`)
- `cueEngine`: Web Audio tones, SpeechSynthesis and vibration
- `cueSettings`: the three toggles, saved on the device
- `useWakeLock`
- `RepButton`

Finishing goes through `completeAction` → `backend.completeSession`, which scores the run on the server (`finalize_participant` in SQL, or `mock/finalize.ts`, which mirrors it). The summary page reads the saved result.

## Scoring UI

- `src/lib/powerups.ts` decides when a power-up is offered and which picks the server accepts. `choose_power_up()` in SQL and the Demo backend apply the same rules.
- `src/lib/report.ts` turns the raw class facts into the coach report: joined, stayed, average completion and effort, drop-off block, attendance per block, top scores. Both backends return the same raw facts (`getClassReport`), so the summary maths is written and tested once.
- The summary page reads the saved run (`getRunResult`), including lifetime XP for the level ring.

## Community

- `src/lib/leaderboard.ts` holds the shared rules: ranking (XP, then sessions, then earliest finish, with SQL `rank()` ties), top 10 plus your pinned row, and the weekly challenge rotation. The SQL views and the Demo store both follow it; `npm run db:parity` loads the same seed into Postgres and checks the boards, challenge progress and friend codes match the Demo store row for row.
- Live updates reuse the hint-then-reread design: `notifyLeaderboard()` sends "changed" on the `leaderboard` broadcast channel (or `/api/leaderboard/stream` in Demo mode), and open boards re-read from the server.
- The Community page shows the challenge card, the three tabs, friends (code, requests, list) on the Friends tab, and your own history.

## i18n

All copy lives in `src/i18n/en.ts`. `ar.ts` is type-checked against it, so a missing key fails the build. `<html lang dir>` is set on the server from a cookie (falling back to Accept-Language). Layout uses logical properties (`ms-`/`pe-`/`start`), so RTL mirrors itself. Arabic-Indic numerals are opt-in. Codes, emails and passwords stay LTR (`dir="ltr"` or `<bdi>`).

## Build slices

1. **Auth + join + readiness** ✅
2. **Builder** ✅: list (duplicate / archive / publish) → edit blocks and steps → template generator → live total with ±3 min warning → auto-balance → simulator → publish → open class (code + QR + roster + start/pause)
3. **Session player** ✅: countdown ring, signals, Web Audio, SpeechSynthesis, haptics, wake lock, reps mode, TV mode, live sync
4. **Scoring UI** ✅: power-ups between blocks, team-boost banner, level ring, one-tap effort rating, coach report (`/coach/class/[id]/report`) and recent classes
5. **Community** ✅: leaderboards (week / all-time / friends) with live updates and your pinned row, weekly challenge, friend requests, history


## Exercise library and chat (added after slice 5)

- **Exercise library:** `public/exercises.json` (873 exercises, made by `npm run library:gen` from the public-domain Free Exercise DB, pinned to one commit). The builder's picker (`ExercisePicker`) searches it by name, muscle, equipment and type; a picked step stores the photo link in `media_url`. Photos load from raw.githubusercontent.com at that pinned commit. YouTube links and direct image/video links still work for custom exercises (`ExerciseMedia` decides how to show each).
- **Class chat:** `ClassChat` (four reactions that float up on every screen, plus a small chat sheet). Same "hint, then re-read" contract as the clock: Supabase broadcast on `chat:<session id>`, or SSE at `/api/sessions/[id]/chat` in Demo mode, plus a 15 s poll. TV mode shows only the floating reactions.

## Level map (added after the design round)

`src/lib/levels.ts` turns a session's timeline into levels (one per block) and scores each with the same `isCredited` rule the XP uses. `src/components/levels/` draws the map, the live map sheet and the chest. The class screen computes levels on every tick from the server clock; the summary gets them in `RunResult.levels`, which both backends build from the timeline plus your skip and finish events (members can already read those, so there's no new migration). See D-80 to D-84.

## Beat game (D-85 to D-88)

An exercise can carry a tempo (`src/lib/tempo.ts`), e.g. squat 3·2·1. When the current step has one, the class screen shows `BeatGame` instead of the countdown ring: three lanes (down · pause · up), soft see-through notes as long as each move, a stick figure that follows the beat (squat and push-up; a breathing circle for anything else) and a rep count. Everything is computed from the server clock on every animation frame, so all phones show the same beat; XP is unchanged.

