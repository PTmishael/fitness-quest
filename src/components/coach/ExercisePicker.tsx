"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { libraryImage, searchLibrary, type LibraryExercise } from "@/lib/exerciseLibrary";
import { useI18n } from "../I18nProvider";

const PAGE = 40;
let cache: Promise<LibraryExercise[]> | null = null;
/** public/exercises.json, fetched once per page load and only when the picker opens. */
function loadLibrary() {
  cache ??= fetch("/exercises.json").then((r) => {
    if (!r.ok) throw new Error(String(r.status));
    return r.json() as Promise<LibraryExercise[]>;
  }).catch((e) => { cache = null; throw e; });
  return cache;
}

/**
 * The exercise library (D-76): search by name, muscle or equipment, preview
 * the start/end photos and instructions, then use it in the workout.
 */
export function ExercisePicker({ onPick, onClose }: { onPick: (x: LibraryExercise) => void; onClose: () => void }) {
  const { t, d } = useI18n();
  const L = t.library;
  const ref = useRef<HTMLDialogElement>(null);
  const [list, setList] = useState<LibraryExercise[] | null>(null);
  const [error, setError] = useState(false);
  const [q, setQ] = useState("");
  const [muscle, setMuscle] = useState("");
  const [equipment, setEquipment] = useState("all");
  const [category, setCategory] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [detail, setDetail] = useState<LibraryExercise | null>(null);

  const load = () => { setError(false); loadLibrary().then(setList, () => setError(true)); };
  useEffect(() => {
    const dlg = ref.current;
    dlg?.showModal();
    load();
    return () => dlg?.close();
  }, []);
  useEffect(() => setShown(PAGE), [q, muscle, equipment, category]);

  const results = useMemo(() => (list ? searchLibrary(list, q, { muscle: muscle || undefined, equipment, category: category || undefined }) : []), [list, q, muscle, equipment, category]);
  const muscleName = (m: string) => (L.muscles as Record<string, string>)[m] ?? m;
  const equipName = (e: string) => (L.equipment as Record<string, string>)[e] ?? e;
  const meta = (x: LibraryExercise) => [L.levels[x.l], ...x.m.map(muscleName), equipName(x.e)].join(" · ");

  return (
    <dialog ref={ref} onClose={onClose} aria-label={L.title}
      className="m-0 h-dvh max-h-none w-full max-w-none bg-canvas p-0 text-ink backdrop:bg-black/70 sm:m-auto sm:h-[90dvh] sm:max-w-2xl sm:rounded-3xl">
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-2 border-b border-line p-3">
          {detail ? (
            <button type="button" className="btn btn-secondary" onClick={() => setDetail(null)}>
              <span aria-hidden className="rtl:-scale-x-100">←</span> {L.back}
            </button>
          ) : <h2 className="grow px-2 text-xl font-extrabold">{L.title}</h2>}
          <button type="button" className="ms-auto inline-flex size-14 items-center justify-center rounded-full bg-surface-2 text-xl"
            aria-label={L.close} onClick={() => ref.current?.close()}>✕</button>
        </header>

        {detail ? (
          <div className="flex grow flex-col gap-4 overflow-y-auto p-4">
            <h3 className="text-2xl font-extrabold" dir="ltr">{detail.n}</h3>
            <p className="text-muted">{meta(detail)}</p>
            <figure>
              <div className="grid grid-cols-2 gap-2">
                {([0, 1] as const).map((f) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img key={f} src={libraryImage(detail.id, f)} alt="" decoding="async"
                    className="aspect-[4/3] w-full rounded-2xl bg-white object-contain" />
                ))}
              </div>
              <figcaption className="mt-1 text-sm text-muted">{L.startEnd}</figcaption>
            </figure>
            {detail.i.length > 0 && (
              <section>
                <h4 className="mb-2 font-bold">{L.howTo}</h4>
                <ol className="list-decimal space-y-2 ps-6" dir="ltr">
                  {detail.i.map((s, i) => <li key={i}>{s}</li>)}
                </ol>
              </section>
            )}
            <button type="button" className="btn btn-primary sticky bottom-0 mt-auto" onClick={() => { onPick(detail); ref.current?.close(); }}>
              {L.use}
            </button>
          </div>
        ) : (
          <>
            <div className="grid gap-2 border-b border-line p-3 sm:grid-cols-3">
              <label className="sm:col-span-3">
                <span className="sr-only">{L.search}</span>
                <input type="search" className="field" value={q} onChange={(e) => setQ(e.target.value)} dir="auto"
                  placeholder={`${L.search} — ${L.searchHint}`} autoComplete="off" />
              </label>
              <Select label={L.muscle} value={muscle} onChange={setMuscle}
                options={[["", L.all], ...Object.keys(L.muscles).map((m) => [m, muscleName(m)] as [string, string])]} />
              <Select label={L.equipmentLabel} value={equipment} onChange={setEquipment}
                options={[["all", L.all], ...Object.keys(L.equipment).map((e) => [e, equipName(e)] as [string, string])]} />
              <Select label={L.category} value={category} onChange={setCategory}
                options={[["", L.all], ...Object.entries(L.categories) as [string, string][]]} />
            </div>
            <div className="grow overflow-y-auto p-3" aria-live="polite">
              {error ? (
                <div className="flex flex-col items-center gap-3 py-10 text-center">
                  <p>{L.loadError}</p>
                  <button type="button" className="btn btn-secondary" onClick={load}>{L.retry}</button>
                </div>
              ) : !list ? (
                <p className="py-10 text-center text-muted">{L.loading}</p>
              ) : results.length === 0 ? (
                <p className="py-10 text-center text-muted">{L.noResults}</p>
              ) : (
                <>
                  <p className="mb-2 text-sm text-muted">{L.results(d(String(results.length)))}</p>
                  <ul className="flex flex-col gap-1">
                    {results.slice(0, shown).map((x) => (
                      <li key={x.id}>
                        <button type="button" onClick={() => setDetail(x)}
                          className="flex min-h-16 w-full items-center gap-3 rounded-2xl px-2 py-1 text-start hover:bg-surface-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={libraryImage(x.id)} alt="" loading="lazy" decoding="async" width={64} height={48}
                            className="h-12 w-16 shrink-0 rounded-lg bg-white object-contain" />
                          <span className="min-w-0">
                            <span className="block truncate font-bold" dir="ltr">{x.n}</span>
                            <span className="block truncate text-sm text-muted">{meta(x)}</span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {shown < results.length && (
                    <button type="button" className="btn btn-secondary mt-3 w-full" onClick={() => setShown((n) => n + PAGE)}>{L.showMore}</button>
                  )}
                </>
              )}
            </div>
            <p className="border-t border-line px-4 py-2 text-xs text-muted">{L.credit}</p>
          </>
        )}
      </div>
    </dialog>
  );
}

function Select({ label, value, onChange, options }: { label: string; value: string; onChange: (v: string) => void; options: [string, string][] }) {
  return (
    <label className="flex flex-col">
      <span className="label !mb-1 text-sm">{label}</span>
      <select className="field" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([v, l]) => <option key={v || "_"} value={v}>{l}</option>)}
      </select>
    </label>
  );
}
