# Connecting Fitness Quest to Supabase

Without Supabase, the app runs in **Demo mode**: everything lives in memory and resets when the server restarts. Connecting Supabase gives you a real database, real accounts, and live sync between phones over the internet.

This takes about 15 minutes. You need a free Supabase account (https://supabase.com) and this repo on your computer with `npm install` done.

> **Status:** the schema has been tested against a local Postgres with every migration applied (`npm run db:test`), but the app has not yet been run against a hosted Supabase project. If something in the dashboard looks different from what's described here, the Supabase UI has probably moved. See [Troubleshooting](#troubleshooting).

---

## 1. Create a project

1. In the Supabase dashboard, click **New project**.
2. Choose a name (for example `fitness-quest`), a database password (save it somewhere), and the region closest to your users.
3. Wait a minute or two for it to start.

## 2. Auth settings

Go to **Authentication → Sign In / Providers** (older dashboards: **Authentication → Providers**).

| Setting | Set it to | Why |
|---|---|---|
| **Email** provider | On (the default) | Coaches and athletes sign up with email and password. |
| **Allow anonymous sign-ins** | **On** | Guests join a class with just a name and a code. Without this, "Join a class" fails for anyone not signed in. |
| **Confirm email** | **Off** for a prototype | With it on, new accounts must click an email link before they can sign in, and the app has no page that receives that link (see the note below). |

Then go to **Authentication → URL Configuration** and set **Site URL** to where the app runs: `http://localhost:3000` for now, and your real address once deployed.

> **If you keep "Confirm email" on:** sign-up shows "Check your email". Clicking the link confirms the account, but doesn't sign the person in. They go back to the app and sign in normally. Supabase's built-in email sender is limited to a few messages per hour, so for real users you'd also set up your own SMTP under **Authentication → Emails**.

## 3. Realtime setting

Live sync (the shared class clock and the live leaderboard) uses **Realtime Broadcast** on public channels named `session:<id>` and `leaderboard`. Messages on them only say "something changed". Every device then re-reads the real state from the database, so a fake message can't move anyone's clock or score.

Go to **Realtime → Settings** and make sure public channels are allowed. The setting is called something like **Allow public access** or "Channel restrictions". New projects allow them by default.

## 4. Create the database

Pick **one** of these.

### Option A: SQL Editor (nothing to install)

1. Open **SQL Editor → New query**.
2. Paste the contents of each file below, **in this order**, and click **Run** after each. Every one should say "Success. No rows returned".

   1. `supabase/migrations/0001_core_schema.sql`
   2. `supabase/migrations/0002_rls.sql`
   3. `supabase/migrations/0003_trusted_functions.sql`
   4. `supabase/migrations/0004_leaderboard_views_realtime.sql`
   5. `supabase/migrations/0005_builder.sql`
   6. `supabase/migrations/0006_scoring_ui.sql`
   7. `supabase/migrations/0007_community.sql`
   8. `supabase/migrations/0008_finish_grace.sql`
   9. `supabase/migrations/0009_hardening.sql`
   10. `supabase/migrations/0010_roster_names_only.sql`
   11. `supabase/migrations/0011_supabase_advisors.sql`
   12. `supabase/migrations/0012_class_chat.sql`
   13. `supabase/migrations/0013_beat_tempo.sql`
   14. `supabase/migrations/0014_two_reactions.sql`
   15. `supabase/migrations/0015_rep_pause_side.sql`

   On GitHub, open each file and use the **Copy raw file** button.

### Option B: Supabase CLI

```bash
npx supabase login
```

```bash
npx supabase init
```

Answer **No** to the editor-settings questions. This only adds `supabase/config.toml`.

```bash
npx supabase link --project-ref <your-project-ref>
```

The project ref is the part of your project URL before `.supabase.co`. It asks for the database password from step 1.

```bash
npx supabase db push
```

## 5. Load the demo data (optional, recommended)

In the **SQL Editor**, paste and run `supabase/seed.sql`. It adds:

- **A demo coach:** `coach@demo.fitnessquest.app`, password `fitnessquest`.
- **The 50-minute "Fitness Quest" workout**, published.
- **Six demo athletes** with a few weeks of history, so the leaderboards aren't empty.
- **An open class with join code `246810`.**

Run it **once**, on an empty database. It fails if the demo users already exist.

> On a project that real people will use, change the demo coach's password afterwards (**Authentication → Users**), or delete that user.

## 6. Point the app at your project

1. In the dashboard, click **Connect** (top of the project page), or open **Project Settings → API Keys**. You need two values:
   - **Project URL**, like `https://abcd1234.supabase.co`
   - **The anon key** (labelled "anon" / "public", or the newer **publishable** key starting with `sb_publishable_`). Either works.

   **Never use the `service_role` or secret key.** The app doesn't need it, and anything starting with `NEXT_PUBLIC_` is sent to every browser.

2. In the project folder, create a file called `.env.local`:

   ```
   NEXT_PUBLIC_SUPABASE_URL=https://abcd1234.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=your-anon-or-publishable-key
   ```

   `.env.local` is already in `.gitignore`, so it won't be committed.

3. Restart the dev server (it only reads env files at start):

   ```bash
   npm run dev
   ```

The **Demo** chip in the header should be gone. That's how you know the app is using Supabase.

## 7. Check that it works

Do these in order. Each step depends on the one before.

1. **Coach sign-in.** Sign in as `coach@demo.fitnessquest.app` / `fitnessquest`. You should land on the coach dashboard with the Fitness Quest workout listed. (The "Continue as demo coach" button only exists in Demo mode.)
2. **Build.** Create a workout from the template, change something, reload. Your change should still be there.
3. **Open a class.** Open the workout as a class. You get a join code and a QR code.
4. **Guest join.** In a private window (or on your phone, on the same network, at your computer's address), join with the code and a name. The guest should appear on the coach's screen within a second or two. If joining fails, anonymous sign-ins are off (step 2).
5. **Live sync.** Start the class. Both screens should show the same time and change exercise together. Pause, skip and resume from the coach's screen.
6. **Scoring.** End the class (or let a short one finish). The athlete sees their XP summary.
7. **Leaderboard.** Open **Community** in a third window, then finish another run. The board should update within a second or two without a reload.

In the dashboard, **Table Editor → xp_ledger** should now have rows. Only the database's own functions can write there.

## 8. Deploying (for example to Vercel)

1. Import the GitHub repo into Vercel. It detects Next.js automatically.
2. Under **Settings → Environment Variables**, add the same two `NEXT_PUBLIC_SUPABASE_*` values, then redeploy.
3. In Supabase, set **Authentication → URL Configuration → Site URL** to your Vercel address.

Wake lock, vibration and "install to home screen" need **HTTPS**, which Vercel gives you. They don't work on a phone opening `http://192.168…` from your computer.

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| The **Demo** chip is still showing | The app didn't pick up `.env.local` | Check the file name and that both variables are set, then restart `npm run dev`. |
| "Join a class" fails for guests | Anonymous sign-ins are off | Step 2. |
| New accounts can't sign in | "Confirm email" is on and the link hasn't been clicked | Click the email link, or turn the setting off (step 2). |
| Demo coach sign-in says "Invalid login credentials" | The seed didn't run, or ran with errors | Check **Authentication → Users** for the demo coach. If it's missing, run `seed.sql` again on an empty database. |
| A migration fails with "already exists" | It was already applied | Run only the files after the last one that succeeded. To start completely over, the simplest way is a new project. |
| Screens don't stay in sync, but a reload shows the right time | Realtime public channels are blocked | Step 3. Devices still resync every 10 s, so it recovers slowly rather than breaking. |
| Leaderboard only changes after a reload | Same as above | Step 3. |
| Supabase's Security Advisor shows an error for `leaderboard_all_time` and `leaderboard_week` ("Security Definer View") | This is on purpose (D-74) | Nothing to do. The views show only public columns. The warnings that signed-in users can run functions are also expected: those functions are the app's API. |
| "Delete my account" fails | The database role can't delete from `auth.users` on your project | Delete the user under **Authentication → Users** instead. Leaderboard rows are removed either way. Please report it so the function can be fixed. |

## What's different from Demo mode

- Data is real and persistent, and each person has their own account.
- The "Continue as demo coach" shortcut is hidden. Sign in with the demo coach's email and password instead.
- Live updates go through Supabase Realtime instead of the app server, so devices can be on different networks.

The security rules (who can read and change what) are described in [`ARCHITECTURE.md`](ARCHITECTURE.md#privacy) and in the migrations themselves.
