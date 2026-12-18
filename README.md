# Fitness Quest

A coach builds a ~50-minute workout. Fitness Quest runs it as a guided, game-like session, scores everyone on the server, and ranks them on a community leaderboard. English and Arabic (RTL).

- Architecture and data model: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- Judgement calls: [`DECISIONS.md`](DECISIONS.md)

## Run it

```bash
npm install
npm run dev
```

Open http://localhost:3000. Without Supabase environment variables the app starts in **Demo mode**: an in-memory store with the full seed data. A "Demo" chip appears in the header.

- Coach: Sign in → **Continue as demo coach** (or `coach@demo.fitnessquest.app` / `fitnessquest`)
- Athlete (second window or a private window): **Join a class** → code **246810**

## Connect Supabase

1. Create a project. Under **Auth → Providers**, enable Email and **Allow anonymous sign-ins** (for guests).
2. Apply the schema and seed (Supabase CLI):
   ```bash
   supabase link --project-ref <ref>
   supabase db push
   psql "$SUPABASE_DB_URL" -f supabase/seed.sql
   ```
3. Create `.env.local`:
   ```
   NEXT_PUBLIC_SUPABASE_URL=https://<ref>.supabase.co
   NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon key>
   ```

## Scripts

| | |
|---|---|
| `npm run dev` / `build` / `start` | Next.js |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run seed:gen` | regenerate `supabase/seed.sql` from `src/lib/seed.ts` |
| `npm run db:test` | apply migrations, seed and scenario tests to a local Postgres (needs `psql`/`createdb`) |
| `npm run test:unit` | cue-timing rules (beeps, voice, no overlap), power-up timing, the coach-report maths, and leaderboard ranking / pinning / challenge rotation |
| `npm run db:parity` | load the seed into a throwaway Postgres and check the SQL leaderboards match the Demo store row for row |
| `npm run e2e` | browser tests: community (live leaderboard, pinned row, friends, privacy, history), auth/join, builder, and a live class with coach + 3 athletes (sync, cues, XP, TV mode, Arabic/RTL, 375 px), and power-ups → summary → coach report. Start a **fresh** Demo-mode server first (the community test expects the untouched seed); set `BASE_URL` if it isn't on :3000 |
