/**
 * Parity check: the Demo-mode leaderboards must rank the seed data exactly like
 * the SQL views. Needs a local Postgres (like db:test). Run: npm run db:parity
 */
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { leaderboard, weeklyChallenge, friendCode } from "../src/lib/server/mock/community";

const DB = "fq_parity";
const sh = (cmd: string) => execSync(process.getuid?.() === 0 ? `su postgres -c ${JSON.stringify(cmd)}` : cmd, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
sh(`dropdb --if-exists ${DB} && createdb ${DB}`);
// Seed timestamps are relative to when the seed was generated, and streaks depend
// on the weekday: regenerate now so both sides see the same "today".
const seed = "/tmp/fq-parity-seed.sql";
execSync(`npx tsx scripts/gen-seed.mts ${seed} && chmod 644 ${seed}`, { stdio: "ignore" });
for (const f of ["supabase/test/00_supabase_stub.sql", ...execSync("ls supabase/migrations/*.sql", { encoding: "utf8" }).trim().split("\n"), seed]) {
  sh(`psql -q -X -v ON_ERROR_STOP=1 -d ${DB} -f ${f.startsWith("/") ? f : `${process.cwd()}/${f}`}`);
}
const q = (sql: string) => JSON.parse(sh(`psql -tA -X -d ${DB} -c ${JSON.stringify(sql)}`).trim() || "null");
const pick = (r: Record<string, unknown>) => ({ rank: Number(r.rank), userId: r.user_id ?? r.userId, xp: Number(r.xp), sessions: Number(r.sessions), streak: Number(r.streak), badges: Number(r.badges), verified: Boolean(r.verified) });

q("select to_json(ensure_weekly_challenge())");
for (const [tab, view] of [["all", "leaderboard_all_time"], ["week", "leaderboard_week"]] as const) {
  const sql = (q(`select coalesce(json_agg(t order by rank, user_id), '[]') from ${view} t`) as Record<string, unknown>[]).map(pick);
  const demo = leaderboard(tab, null).rows.map((r) => pick(r as unknown as Record<string, unknown>));
  demo.sort((a, b) => a.rank - b.rank || String(a.userId).localeCompare(String(b.userId)));
  assert.deepEqual(demo, sql, `${tab} board differs`);
  if (tab === "week") {
    const sqlCh = (q(`select coalesce(json_agg(json_build_object('u', user_id, 'c', challenge_progress)), '[]') from ${view}`) as { u: string; c: number }[]);
    const demoCh = leaderboard("week", null).rows;
    for (const s of sqlCh) assert.equal(demoCh.find((r) => r.userId === s.u)?.challenge, s.c, "challenge progress " + s.u);
  }
  console.log(`✔ ${tab}: ${sql.length} rows identical (rank, XP, sessions, streak, badges, verified)`);
}
const ch = q("select row_to_json(c) from challenges c");
const demoCh = weeklyChallenge(null);
assert.equal(demoCh.kind, ch.kind); assert.equal(demoCh.target, ch.target);
console.log(`✔ weekly challenge: ${ch.kind} × ${ch.target} in both`);
const id = "00000000-0000-4000-8000-000000000101";
assert.equal(friendCode(id), q(`select to_json(friend_code) from profiles where id = '${id}'`));
console.log("✔ friend codes identical");
sh(`dropdb ${DB}`);
