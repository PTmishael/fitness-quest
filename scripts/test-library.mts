// Exercise library + media helpers (D-76).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { libraryImage, mediaKind, searchLibrary, youtubeId, type LibraryExercise } from "../src/lib/exerciseLibrary";
import { applyLibrary, cueFrom, stepFromLibrary } from "../src/lib/libraryStep";
import { instantiateTemplate } from "../src/lib/template";
import { issuesFor, sanitizeWorkout } from "../src/lib/validate";

const lib: LibraryExercise[] = JSON.parse(readFileSync("public/exercises.json", "utf8"));
assert.ok(lib.length > 800, "library loaded");
const ids = new Set(lib.map((x) => x.id));

// YouTube in its common shapes
for (const u of ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/dQw4w9WgXcQ?t=3", "https://www.youtube.com/shorts/dQw4w9WgXcQ", "https://m.youtube.com/embed/dQw4w9WgXcQ"])
  assert.equal(youtubeId(u), "dQw4w9WgXcQ", u);
assert.equal(youtubeId("https://example.com/watch?v=dQw4w9WgXcQ"), null, "not youtube");
assert.equal(mediaKind("https://youtu.be/dQw4w9WgXcQ")?.kind, "youtube");
assert.equal(mediaKind(libraryImage("Plank"))?.kind, "frames");
assert.equal(mediaKind("https://x.test/a.mp4")?.kind, "video");
assert.equal(mediaKind("https://x.test/a.gif")?.kind, "image");
assert.equal(mediaKind(null), null);
assert.equal(mediaKind("javascript:alert(1)"), null, "only http(s)");

// Search: name, muscle filter, equipment filter
const squats = searchLibrary(lib, "goblet squat");
assert.ok(squats.some((x) => x.id === "Goblet_Squat"), "finds Goblet_Squat");
const chest = searchLibrary(lib, "", { muscle: "chest", equipment: "" });
assert.ok(chest.length > 5 && chest.every((x) => x.m.includes("chest") && x.e === ""), "filters combine");

// Template steps all point at real library photos
let n = 0; const fresh = () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`;
const tpl = instantiateTemplate("en", fresh);
const media = tpl.blocks.flatMap((b) => b.steps).map((s) => s.mediaUrl).filter(Boolean) as string[];
assert.ok(media.length >= 20, `template has photos (${media.length})`);
for (const m of media) {
  const id = decodeURIComponent(m.split("/exercises/")[1].split("/")[0]);
  assert.ok(ids.has(id), `template media id exists: ${id}`);
}

// Library → step makes a valid workout; swapping keeps timing
const plank = lib.find((x) => x.id === "Plank")!;
const jump = lib.find((x) => x.c === "plyometrics")!;
const s = stepFromLibrary(plank, "00000000-0000-4000-8000-000000000001");
assert.ok(s.mediaUrl && s.name && cueFrom(plank).length <= 240);
const j = stepFromLibrary(jump, "00000000-0000-4000-8000-000000000002");
assert.equal(j.isHighImpact, true, "jumps are high impact");
const swapped = applyLibrary({ ...s, durationSeconds: 77, intensity: "hard", coachingCue: "mine" }, jump);
assert.equal(swapped.durationSeconds, 77); assert.equal(swapped.intensity, "hard"); assert.equal(swapped.coachingCue, "mine");
assert.equal(swapped.name, jump.n.slice(0, 60));
const w = { ...tpl, blocks: [{ ...tpl.blocks[0], steps: [s, { ...j, lowImpactAlternative: "Step back" }] }] };
assert.deepEqual(issuesFor(w), [], "library steps have no issues");
const clean = sanitizeWorkout({ ...w, targetSeconds: 3000 }, fresh);
assert.equal(clean.blocks[0].steps[0].mediaUrl, s.mediaUrl, "server keeps library photo links");
const yt = sanitizeWorkout({ ...w, targetSeconds: 3000, blocks: [{ ...w.blocks[0], steps: [{ ...s, mediaUrl: "https://youtu.be/dQw4w9WgXcQ" }] }] }, fresh);
assert.equal(yt.blocks[0].steps[0].mediaUrl, "https://youtu.be/dQw4w9WgXcQ", "server keeps YouTube links");

console.log("library tests passed");
