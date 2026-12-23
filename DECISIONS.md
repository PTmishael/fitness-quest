# Decisions

Where the spec was ambiguous I picked an option and kept going. Each one can be reversed.

| # | Decision | Why |
|---|---|---|
| D-01 | **Next.js 16** (current stable), Tailwind **v4** with `@theme` tokens, TypeScript 5.9 (not 7). | Latest stable. Next 16 renames `middleware` to `proxy.ts`. TS 7 isn't supported by Next's tooling yet. |
| D-02 | Demo mode keeps its store **in the Next.js server process** (on `globalThis`), not in `localStorage`. | Two browser windows must share one class. It also keeps XP calculation off the client even in Demo mode. |
| D-03 | Join codes are **6 digits** (not alphanumeric). | The spec asks for a big *numeric* keypad. 1M codes is plenty, since uniqueness only applies to sessions that haven't ended. |
| D-04 | **No in-app QR scanner.** The QR encodes `/join?code=123456`, and the phone's own camera opens it pre-filled. | Every phone camera reads QR codes. This avoids camera permissions and a heavy scanner library (better Lighthouse score). |
| D-05 | Guests use **Supabase anonymous sign-in**. Upgrading to an account keeps the same user ID, so XP carries over. | Real auth identity, so RLS works the same for guests. Requires "Allow anonymous sign-ins" in Supabase Auth. |
| D-06 | Anonymous display names look like "Swift Falcon" and are generated in the user's language. Real name is opt-in (`show_real_name`). | §6: anonymous by default. |
| D-07 | Prototype: anyone can sign up as a **Coach** (role from sign-up metadata, set once by the DB trigger). Users can't change their role afterwards (column grant). Guests who upgrade stay athletes. | Simplest working setup. In production, coach access would be granted by invite or admin. |
| D-08 | Readiness is confirmed **once per account** (`readiness_confirmed_at`), not before every session. | §9 says "first-run screen". |
| D-09 | A session freezes a **copy of the timeline** when it opens. | Later edits can't change a running class or rewrite XP after the fact. |
| D-10 | Rest steps (`type = rest` and auto-inserted rests) earn **0 XP**. The XP formula uses only work steps. | "Completed step duration" with rest included would reward waiting. |
| D-11 | A step counts as completed only when the **server clock** has passed its end. There's no partial credit for the step in progress when you end early. | Can't be gamed, and it matches "completed_step_duration". |
| D-12 | Late joiners get credit only for steps that **start after they joined**. | Fair, and the server can check it. |
| D-13 | A day counts toward the streak only if the session completed **at least one full block**. The streak bonus (10 × days, max 100) is paid **once per day**. | Stops someone from farming the streak bonus by opening and closing sessions. |
| D-14 | Repair token: if the last active day was **2 days ago** (one missed day) and no token has been spent this ISO week, the streak continues. Streaks show as 0 on read once the gap is too large. | §5. "Week" means the ISO week, Monday 00:00 UTC. |
| D-15 | "Full 50" badge = 100% of work steps completed in a session of at least 47 minutes. "Consistent" = 5 sessions in the current ISO week. | Allows for workouts a coach trims slightly below 50:00. |
| D-16 | Power-ups: **double XP** applies to the *next* block. **+30 s rest** is a personal time-out: in a class it doesn't move the shared clock, and in solo play it adds 30 s. **Team boost** gives the chooser +25 XP and shows a banner to the class. One per session, logged in `session_participants.power_up` and the ledger. | The shared clock must stay identical for everyone. |
| D-17 | Unverified (flagged) XP is **stored and shown, but not ranked** on leaderboards. Rows show a verified ✓ only when every run in the window is clean. | §6: honest leaderboard without silently discarding data. |
| D-18 | Weekly challenge rotates by ISO week number between **3 sessions / 120 minutes / 2,500 XP**. Created lazily by `ensure_weekly_challenge()`. | §6: "one auto-generated goal". |
| D-19 | The Friends tab ranks **this week** among accepted friends whose visibility is public or friends. | More motivating than all-time, as the spec notes. |
| D-20 | Leaderboard views run with owner rights (`security_invoker = false`) **on purpose**. They are the only public window and select a fixed, safe column list. | The Supabase linter will warn about this. That's expected. |
| D-21 | Arabic shows **Latin digits by default**. Arabic-Indic numerals are a toggle on the profile page (when the UI is in Arabic). Codes, emails and passwords always render LTR. | Common in Gulf fitness apps. §8 makes it optional. |
| D-22 | The template is **bilingual data** (exercise names in EN + AR), instantiated in the coach's language. Exercise names a coach authors are content, not UI copy, so they are not in the dictionary. | §8 "all UI strings through a dictionary" applies to UI copy. |
| D-23 | Main block (20:00) = **three 6:40 "Arena" blocks** so the template generator matches "Warm-up / 3 main blocks / finisher / cool-down". | Reconciles §2 with the §3 table. Total is exactly 50:00, checked in tests. |
| D-24 | Accent colour is **violet** `#a78bfa`, separate from the four signal colours (green/amber/red/blue). | An accent that looks like a signal colour would read as a cue during a session. |
| D-25 | No web fonts. System UI stack with Arabic fallbacks. | Lighthouse ≥ 90 and works offline. |

## Slice 2 — builder

| # | Decision | Why |
|---|---|---|
| D-26 | The builder **autosaves** 1.2 s after the last edit and shows "Saving… / All changes saved / Unsaved changes". It also warns before you leave with unsaved edits. Publish and Open class save first. | Fewer lost edits than a Save button. |
| D-27 | Each save sends the **whole workout document** to `save_workout()`, which replaces blocks and steps in one transaction. It runs with the caller's rights (`SECURITY INVOKER`), so RLS still checks ownership. The server cleans and clamps the document first. | Atomic and simple. A bad save rolls back completely (DB-tested). |
| D-28 | **Published workouts stay editable.** Classes that are already open keep their frozen timeline (D-09). Edits only apply to classes opened afterwards. | Coaches fix typos all the time, and running classes stay unaffected. |
| D-29 | **Auto-balance** adjusts inter-step rest, preferring main, finisher and skill blocks, clamped to 0–300 s. Any leftover too small to spread across rest slots goes into the **final step's duration**, so the total lands exactly on target. If rests hit their limits, it says how much the coach still needs to change. | "Hit 50:00" means exactly 50:00. |
| D-30 | You can only **publish** with a title, at least one exercise, a named exercise, a target rep count for reps exercises, and a low-impact alternative for every high-impact one. Drafts can be saved with issues. | §9 safety rule, enforced in the UI, the server action and the DB (CHECK constraint + publish trigger). |
| D-31 | Switching an exercise to **Rest** sets it to easy and not high-impact, and hides intensity and alternative. | Rest can't be high-impact. |
| D-32 | The **simulator** has its own local clock (1×/4×/16×/60×, scrub, previous/next exercise, skip block, Esc to close) and no audio or XP. It renders the same `PlayerFrame` component the live player will use. | What the coach previews is exactly what athletes will see. |
| D-33 | Block colours in the builder are muted violets and greys, **never** the signal colours. | Avoids confusion with the session signals. |
| D-34 | The host screen refreshes every 2 s for now. Realtime broadcast replaces this in slice 3. The QR code is generated server-side as SVG (black on white for reliable scanning). | It works today, and live sync gets built properly with the player. |
| D-35 | There's no delete for workouts, only **archive** (read-only until restored). | The spec lists archive. Past sessions still reference the workout. |

## Slice 3 — session player

| # | Decision | Why |
|---|---|---|
| D-36 | In a class, the **coach owns the shared clock**: pause, skip step, skip block and end class. An athlete's "Skip" is **personal**: that step is marked skipped and earns no XP, but their clock stays on the class clock. Athletes always have Pause hidden and End visible. | Every screen in the room has to show the same time. Athletes still get one-tap control over their own effort. |
| D-37 | **End never asks twice.** An athlete's End saves their run straight away, with partial XP from the server (D-11), and opens the summary. The coach's End finishes the class for everyone and scores every participant. | §9. Scoring is idempotent, so a double tap does no harm. |
| D-38 | **Cue timing** (`src/lib/cueplan.ts`, unit-tested): beeps at 3, 2 and 1 s before every transition (a higher final beep at 1 s); a rising chime when a block or the session ends; a low tone when rest starts. Voice: the exercise name at the start of each work step, "Halfway" (steps ≥ 20 s), "Ten seconds" (≥ 25 s), "Next: …" 8 s before the end (≥ 15 s), and "Rest. Next: …" at the start of each rest (≥ 6 s). | Short steps get fewer words, so the voice never talks over the beeps. |
| D-39 | **Voice and beeps never overlap**: voice lines are timed outside each 3-second beep window, and any speech still running is cancelled before a beep. | §4 "must not overlap". |
| D-40 | **Cues only fire for time that actually passes.** If the clock jumps more than 1.5 s (a skip, a resync after a sleeping tab, a late join), nothing replays. | Waking a phone shouldn't trigger a burst of old beeps. |
| D-41 | Sound, voice and haptics are **three separate toggles**, saved on the device (`localStorage`). Browsers only allow audio after a tap, so the lobby has a **Sound check** button that unlocks it, and any tap in the player also does. | §4 "muted independently". |
| D-42 | **Live sync**: the client measures its clock offset from the server (half the round trip), then counts locally between updates. A state change sends a "changed" hint (Supabase Realtime broadcast, or server-sent events in Demo mode), and clients then re-read the state from the server. Clients also resync every 10 s. | A broadcast can't set anyone's clock, and late joiners compute their position from the same anchor. Replaces the 2 s polling from D-34. |
| D-43 | **Reps mode**: the tap button counts locally for instant feedback and reports the total once per step. The server never uses reps for XP, only to flag implausible counts (D-17). | Reps can't be verified, so they're for motivation only. |
| D-44 | **Modify** (the low-impact alternative) opens with a tap or a sideways swipe on the exercise, and closes when the step changes. Its label is "Modify", never "easier". | §9 tone. |
| D-45 | **TV mode** turns on with `?mode=tv` or the 📺 button. It tries to go fullscreen, but a browser refusal is harmless. It shows the block, exercise, a timer at 30 % of the screen height, what's next, and a shared class progress bar. | Readable from 4–5 m. Fullscreen needs a tap, so the URL alone gives the layout without fullscreen. |
| D-46 | **Wake lock** is held while the class is live and taken again when the tab comes back. Where the browser doesn't support it, the player works normally without it. | §4 graceful fallback. |
| D-47 | The **summary page re-reads the saved result** from the server rather than receiving it from the player. | It reloads correctly and can't be edited in the URL. |

## Slice 4 — scoring UI

| # | Decision | Why |
|---|---|---|
| D-48 | Power-ups are offered in the **last 30 s of each block** (not the last block) and apply to the **next** block. The server re-checks the timing against its own clock and accepts a pick up to 5 s late. Picks at any other time are refused. | "A choice between blocks", and the client can't pick a block after seeing how it went. |
| D-49 | **+30 s rest** in a class doesn't move the shared clock. Instead, the work steps that start in the first 30 s of the next block are recorded as **skipped for that athlete** (no XP), and their screen shows "Bonus rest — back in N s". The choice card says it isn't scored. *(Replaces the class part of D-16.)* | Resting while still earning XP would be dishonest. This reuses the existing skip rule, so the SQL scoring is unchanged. |
| D-50 | **Team boost** shows a banner on every screen in the class, including the coach's and the TV. The banner is driven by a count of boosts in the session state, so late joiners don't see old ones. It doesn't name who used it. | Social pull with no pressure. |
| D-51 | "Not now" hides the offer until the next block boundary. Choosing nothing is always fine, and the copy says so. | §9 tone. |
| D-52 | **Level ring** on the summary fills from your XP before this run to your XP now, and says "Level up!" when you cross 1,000. Levels count all of your own XP, including unverified runs. Leaderboards still exclude unverified XP (D-17). | Levels are personal progress. Rankings are the competitive part. |
| D-53 | **Effort rating** is five emoji buttons. One tap saves it, a second tap changes it, and there's no confirm step. It can only be set on your own **finished** run (RLS). The coach sees only the **class average**, never an individual rating, and the summary tells the athlete that. | Honest answers need privacy. |
| D-54 | **Coach report** shows: joined, stayed to the end, average completion, average effort (with the number of ratings), drop-off point (the block where the most people left more than 1.5 s before the class clock stopped), attendance per block, top 3 verified scores, and a table of everyone with a "not verified" tag. If the coach ends the class early, that isn't counted as people dropping off. | Covers the §2 report list. Ending at 20:00 is a coach decision, not drop-off. |
| D-55 | The coach dashboard lists **recent classes** (last 10) with Open / Report links. A report for a class that's still running refreshes every 5 s. | Easy to find a report after class. |
| D-56 | **Voice and vibration wait for a tap.** Chrome deprecates `speechSynthesis.speak()` and `navigator.vibrate()` without user activation. Until the page has been tapped, the player is visual-only and shows a "🔊 Tap to turn on sound" button. The tap is usually already there from the join flow, so the button only appears after a reload mid-class. | No console deprecations, and it's clear why sound is off. |

## Slice 5 — community

| # | Decision | Why |
|---|---|---|
| D-57 | **Weeks run Monday 00:00 to Sunday 24:00 UTC** for the This Week board and the weekly challenge. | One shared boundary for everyone, so a board never disagrees between devices. |
| D-58 | The **weekly challenge rotates** by ISO week number: 3 sessions → 120 active minutes → 2,500 XP. Each person sees their own progress bar. The card also shows how many people have reached it, as a count only. | One goal for everyone, with variety week to week. Showing a count adds social pull without naming anyone. |
| D-59 | Boards show the **top 10**. If you're outside it, your own row is pinned underneath, with your real rank. | §6. Ten rows fit a phone screen without scrolling past the challenge. |
| D-60 | **Friends need consent.** Everyone has an 8-character friend code (derived from their user id). Entering a code sends a request, and the other person must accept it. If they had already asked you, entering their code accepts it. Clients can't write the friendships table directly; only `add_friend` / `respond_friend` / `remove_friend` can. | The old policy in 0002 let a user create an accepted friendship on their own. 0007 closes that. |
| D-61 | The **Friends board** shows you and your accepted friends, ranked by this week's XP. Pending requests aren't on it. | A weekly friends board stays motivating; an all-time one gets dominated by one person. |
| D-62 | If you're **private, friends-only or have left the leaderboard**, the Community page tells you why you're not listed and links to Profile. Friends-only people appear only on their friends' boards. | People shouldn't wonder where they went. |
| D-63 | **Live updates**: a finish, a coach ending the class, a friend change or a privacy change sends a "leaderboard changed" hint (Supabase broadcast, or server-sent events in Demo mode). Open boards then re-read from the server. Rows whose rank or XP changed flash once. | Same hint-then-reread design as the session clock (D-42). |
| D-64 | **History** lists your own finished runs (newest first, last 20) with XP and completion, each linking to its summary. Only you can see it. | §2 "own history". |
| D-65 | **Finishing at the scheduled end counts as the full run.** A device sends "end" or "complete" when its own clock reaches the total, but the server's clock can still be a few milliseconds short. A finish within 1.5 s of the total, while the clock is running, now snaps to the total (`session_finish_position_ms` in 0008 and the Demo store). | Found by the browser tests. Before this, athletes could sometimes miss the end chime and the final step's XP and block bonus. |

## Final review — hardening

| # | Decision | Why |
|---|---|---|
| D-66 | **Bonuses can't outpace real work.** The block bonus (50 per completed block) and the team boost (+25) are each capped at the run's credited work seconds. Normal workouts are unaffected: the 50-minute template earns 350 in block bonuses from about 2,400 s of work. A 16-second test class now earns a 16 XP block bonus instead of 50. | Without the cap, a workout of hundreds of 5-second blocks, or a 5-second workout repeated, earned about ten times normal XP. |
| D-67 | **No parallel runs.** The existing check (credited work ≤ time since joining) now also applies across runs: verified runs that overlap in time can't together credit more work than the time they span. A run that fails the check is flagged `overlapping_runs`, shown but not ranked. Leaving one class and then joining another still passes. | Running two sessions in two tabs would otherwise double XP. |
| D-68 | **Only trainers can create workouts, in the database as well as the app.** RLS now checks `profiles.role = 'trainer'` on insert. | With Supabase, the API is reachable directly with the public anon key, so a check in the app alone isn't enough. |
| D-69 | **Classmates can't see each other's runs.** An athlete reads only their own participant row and events; the host reads everyone's for the report. No client can read the `effort_rating` column: athletes read their own with `my_effort()`, and the host gets only the average and count from `class_effort()`. | D-53 promised coaches only see the average, but before this, any classmate could read everyone's rating through the API. |
| D-70 | **Least privilege.** API roles lose TRUNCATE, TRIGGER and REFERENCES on every table, and clients can no longer set `session_events.server_ts` or `id`. | Defence in depth: none of these was reachable through the REST API, but none is needed. |
| D-71 | **Every tap target is at least 56 px**, header included. On phones the header shows the logo mark only; the app name stays for screen readers and is the home page heading. | The Arabic name didn't fit beside the nav at 375 px and was cut off. |

## Connecting Supabase

| # | Decision | Why |
|---|---|---|
| D-72 | **The class roster is names only.** `session_roster()` returns user id, display name and avatar colour. | It also returned each classmate's effort rating, XP and power-up, which broke D-69. Found while setting up the real project. |
| D-73 | **Signed-out visitors can run one function: `peek_session()`**, which checks a join code before the guest signs in. Everything else needs a session (guests sign in anonymously, which counts as signed in). Trigger functions aren't callable by anyone. | Supabase lets the `anon` role run every new function by default. Most refused anyway, but nothing beyond the code check should be reachable without signing in. |
| D-74 | **The leaderboard views stay `security definer`.** Supabase's advisor marks this as an error, but it's on purpose: the views read private tables (XP, profiles) and expose only rank, display name, XP, sessions, streak and the verified flag. Making them run as the caller would hide everyone else's rows. | This is the "public leaderboard through a view that excludes sensitive columns" from the spec. |
| D-75 | **Policies call `auth.uid()` once per query, not once per row**, and every foreign key has an index. | Supabase's performance advisor. Doesn't matter at demo size, but costs nothing. |
| D-76 | **The exercise library is the public-domain Free Exercise DB (873 exercises, 2 photos each), not Muscle & Strength.** Picking from the library is the main way to add an exercise; "Custom exercise" stays for YouTube or your own moves. Photos are linked at a pinned commit; names and instructions are English only. | Muscle & Strength's photos and videos are copyrighted, so copying them into the app needs their permission. The free set can be used anywhere, including paid apps. Before a real launch, copy the photos into Supabase Storage instead of linking. |
| D-77 | **Class chat = 4 quick reactions + a small text window, in classes only.** 140 characters; one text every 2 s and one reaction every 0.7 s per person; the coach can turn text off (reactions keep working) and mute one person; messages are deleted when the class ends. While the power-up card shows, the reaction row hides so the card fits on a phone. | Keeps it social without becoming a distraction or a moderation problem. Nothing is kept after class. |
| D-78 | **Voice / open-mic chat is not built.** | You asked to leave it out for now. |
| D-79 | **A phone ignores any class update older than the one it already has.** | A slow 10-second check-in could overwrite a newer "class started" message and leave a phone on "waiting" for up to 10 s. |
| D-80 | **The workout is a level map: every block is a level.** Stars per level come from how much of its work you were credited for: all of it = 3, two-thirds or more = 2, any = 1. Shown in the lobby, during class (a "Level 2 of 7" row above the bar opens the live map; the bar is split per level; a "Level cleared!" message after each level) and on the summary with the Full 50 chest. | You picked the level-map design. Stars use the same credit rule as XP, so the map always agrees with the score. Display only: XP is still computed by the server, and no database change was needed. |
| D-81 | **The app keeps its violet accent instead of the design's gold.** | Gold is too close to the amber "get ready" signal colour; the timer colours must never be confused with decoration. |
| D-82 | **The map opens from a row above the progress bar, not a header button.** That row and the "Level cleared!" message hide while the power-up card is showing. | At 375 px a fifth header button squeezed the title onto two lines and pushed the power-up card behind the bottom buttons. |
| D-83 | **Stars during class are a preview; the summary is the final word.** | A phone doesn't hear about the coach's "skip block", so it can briefly show 3 stars for a skipped level. The summary is built from the server's own skip and finish records. |
| D-84 | **"Not played" only marks levels that ran before you joined.** A level you reached but didn't finish reads "Played", with the stars you earned. | No shaming copy (§9): ending early is "progress at your pace". |
