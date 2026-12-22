/**
 * The exercise library (D-76): Free Exercise DB by yuhonas — 873 exercises
 * with two photos each (start and end position), released into the public
 * domain (Unlicense). Pinned to one commit so pictures can't change or vanish
 * under a saved workout. `public/exercises.json` is generated from it by
 * `npm run library:gen` and only loaded when the coach opens the picker.
 */
export const LIBRARY_COMMIT = "a304abf2afcf2d2e89db658431f2a1ae52b5ebf1";
export const LIBRARY_IMAGE_BASE = `https://raw.githubusercontent.com/yuhonas/free-exercise-db/${LIBRARY_COMMIT}/exercises/`;
export const LIBRARY_SOURCE_URL = "https://github.com/yuhonas/free-exercise-db";

export type LibraryLevel = "beginner" | "intermediate" | "expert";

/** One row of public/exercises.json (short keys keep the file small). */
export interface LibraryExercise {
  /** folder name in the library, e.g. "Bodyweight_Squat" */
  id: string;
  /** name */
  n: string;
  /** level */
  l: LibraryLevel;
  /** equipment ("" = none) */
  e: string;
  /** category: strength, stretching, plyometrics, cardio, … */
  c: string;
  /** primary muscles */
  m: string[];
  /** step-by-step instructions */
  i: string[];
}

/** The start-position photo; the player alternates it with the end position. */
export const libraryImage = (id: string, frame: 0 | 1 = 0) => `${LIBRARY_IMAGE_BASE}${encodeURI(id)}/${frame}.jpg`;

/**
 * How to show a step's media link:
 *  - frames  : a library photo → alternate start/end photos (looks like a slow GIF)
 *  - youtube : thumbnail, tap to play in a sheet
 *  - video   : .mp4 / .webm → muted loop
 *  - image   : any other https link (jpg, png, gif, webp…)
 */
export type MediaKind =
  | { kind: "frames"; frames: [string, string] }
  | { kind: "youtube"; id: string; thumb: string; embed: string }
  | { kind: "video"; src: string }
  | { kind: "image"; src: string };

export function mediaKind(url: string | null | undefined): MediaKind | null {
  if (!url || !/^https:\/\//i.test(url)) return null;
  if (url.startsWith(LIBRARY_IMAGE_BASE) && /\/0\.jpg$/.test(url)) {
    return { kind: "frames", frames: [url, url.replace(/\/0\.jpg$/, "/1.jpg")] };
  }
  const yt = youtubeId(url);
  if (yt) {
    return { kind: "youtube", id: yt, thumb: `https://i.ytimg.com/vi/${yt}/hqdefault.jpg`, embed: `https://www.youtube-nocookie.com/embed/${yt}?autoplay=1&mute=1&playsinline=1&rel=0` };
  }
  if (/\.(mp4|webm)(\?|#|$)/i.test(url)) return { kind: "video", src: url };
  return { kind: "image", src: url };
}

/** youtube.com/watch?v=, youtu.be/, /shorts/, /embed/ → the 11-character video id. */
export function youtubeId(url: string): string | null {
  let u: URL;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^(www\.|m\.|music\.)/, "");
  let id: string | null = null;
  if (host === "youtu.be") id = u.pathname.slice(1).split("/")[0];
  else if (host === "youtube.com" || host === "youtube-nocookie.com") {
    id = u.searchParams.get("v") ?? u.pathname.match(/^\/(?:shorts|embed|live)\/([^/?#]+)/)?.[1] ?? null;
  }
  return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
}

/** Library level → the builder's intensity. */
export const LEVEL_INTENSITY = { beginner: "easy", intermediate: "medium", expert: "hard" } as const;

/** Lower-case, accent-free, punctuation-free text for search. */
export const searchKey = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();

/** Every word of the query must start a word of the exercise's name, muscles or equipment. */
export function searchLibrary(list: LibraryExercise[], query: string, filters: { muscle?: string; equipment?: string; category?: string } = {}) {
  const words = searchKey(query).split(" ").filter(Boolean);
  return list.filter((x) => {
    if (filters.muscle && !x.m.includes(filters.muscle)) return false;
    if (filters.equipment !== undefined && filters.equipment !== "all" && x.e !== filters.equipment) return false;
    if (filters.category && x.c !== filters.category) return false;
    if (!words.length) return true;
    const hay = ` ${searchKey(`${x.n} ${x.m.join(" ")} ${x.e}`)}`;
    return words.every((w) => hay.includes(` ${w}`));
  });
}
