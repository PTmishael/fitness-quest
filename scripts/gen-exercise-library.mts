// Builds public/exercises.json from Free Exercise DB (public domain), pinned to
// LIBRARY_COMMIT. Run: npm run library:gen
import { writeFileSync } from "node:fs";
import { LIBRARY_COMMIT, type LibraryExercise } from "../src/lib/exerciseLibrary";

interface Raw { id: string; name: string; level: string; equipment: string | null; category: string; primaryMuscles: string[]; instructions: string[]; images: string[] }

const url = `https://raw.githubusercontent.com/yuhonas/free-exercise-db/${LIBRARY_COMMIT}/dist/exercises.json`;
const res = await fetch(url);
if (!res.ok) throw new Error(`${url}: ${res.status}`);
const raw = (await res.json()) as Raw[];
const out: LibraryExercise[] = raw
  // the player shows start + end photos, so keep exercises that have both
  .filter((x) => x.images.length >= 2 && x.images[0] === `${x.id}/0.jpg` && x.images[1] === `${x.id}/1.jpg`)
  .map((x) => ({
    id: x.id,
    n: x.name.trim(),
    l: (["beginner", "intermediate", "expert"].includes(x.level) ? x.level : "beginner") as LibraryExercise["l"],
    e: !x.equipment || x.equipment === "body only" ? "" : x.equipment,
    c: x.category,
    m: x.primaryMuscles,
    i: x.instructions.map((s) => s.trim()).filter(Boolean),
  }))
  .sort((a, b) => a.n.localeCompare(b.n));
writeFileSync(new URL("../public/exercises.json", import.meta.url), JSON.stringify(out));
console.log(`${out.length} exercises → public/exercises.json`);
