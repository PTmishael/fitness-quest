"use client";

import { moveFor, type Move } from "@/lib/tempo";

type Pt = [number, number];
type Pose = Record<string, Pt>;
interface Def {
  up: Pose; down: Pose; bones: [string, string][]; head: number;
  /** Several-step moves (burpee): poses for going down, and for coming back up. */
  downFrames?: Pose[]; upFrames?: Pose[];
}

/**
 * Side-view stick figures for the beat game (D-95). Each move has two poses:
 * "up" (top, depth 0) and "down" (bottom, depth 1). The body is drawn between
 * them by the beat's depth; feet (or hands) that stay planted share a point.
 * viewBox 0 0 300 190, floor at y = 180.
 */
/** Burpee: stand → hands to the floor → legs back to a plank → feet in → jump. */
const BURPEE: Record<"stand" | "crouch" | "plank" | "jump", Pose> = {
  stand: { head: [158, 24], sh: [158, 50], hand: [164, 104], hip: [160, 104], knee: [161, 142], ankle: [160, 180], toe: [184, 180] },
  crouch: { head: [204, 112], sh: [188, 128], hand: [200, 180], hip: [140, 136], knee: [176, 140], ankle: [160, 180], toe: [184, 180] },
  plank: { head: [244, 92], sh: [222, 106], hand: [222, 180], hip: [132, 140], knee: [86, 159], ankle: [40, 178], toe: [52, 182] },
  jump: { head: [158, 30], sh: [158, 56], hand: [168, 8], hip: [160, 104], knee: [162, 138], ankle: [160, 168], toe: [180, 170] },
};

const DEFS: Record<Move, Def> = {
  squat: {
    up: { head: [158, 24], sh: [158, 50], hip: [160, 104], knee: [161, 142], ankle: [160, 180], toe: [184, 180], hand: [166, 104] },
    down: { head: [176, 66], sh: [166, 84], hip: [126, 126], knee: [170, 130], ankle: [160, 180], toe: [184, 180], hand: [214, 92] },
    bones: [["sh", "hip"], ["hip", "knee"], ["knee", "ankle"], ["ankle", "toe"], ["sh", "hand"]], head: 14,
  },
  pushup: {
    up: { head: [244, 92], sh: [222, 106], elbow: [222, 143], hand: [222, 180], hip: [132, 140], foot: [40, 178] },
    down: { head: [250, 138], sh: [226, 150], elbow: [196, 158], hand: [222, 180], hip: [132, 162], foot: [40, 178] },
    bones: [["foot", "hip"], ["hip", "sh"], ["sh", "elbow"], ["elbow", "hand"]], head: 13,
  },
  lunge: {
    up: { head: [148, 30], sh: [148, 56], hip: [148, 110], kneeF: [172, 143], ankleF: [188, 180], kneeB: [126, 146], ankleB: [108, 178], hand: [158, 110] },
    down: { head: [148, 60], sh: [148, 86], hip: [148, 140], kneeF: [188, 138], ankleF: [188, 180], kneeB: [136, 176], ankleB: [108, 178], hand: [158, 140] },
    bones: [["sh", "hip"], ["hip", "kneeF"], ["kneeF", "ankleF"], ["hip", "kneeB"], ["kneeB", "ankleB"], ["sh", "hand"]], head: 14,
  },
  hinge: {
    up: { head: [150, 24], sh: [150, 50], hip: [150, 104], knee: [152, 142], ankle: [150, 180], toe: [174, 180], hand: [156, 100] },
    down: { head: [192, 64], sh: [170, 78], hip: [124, 106], knee: [146, 142], ankle: [150, 180], toe: [174, 180], hand: [170, 128] },
    bones: [["sh", "hip"], ["hip", "knee"], ["knee", "ankle"], ["ankle", "toe"], ["sh", "hand"]], head: 14,
  },
  plank: {
    up: { head: [244, 92], sh: [222, 106], hand: [222, 180], hip: [132, 140], knee: [86, 159], foot: [40, 178], knee2: [86, 159], foot2: [40, 178] },
    down: { head: [244, 92], sh: [222, 106], hand: [222, 180], hip: [136, 134], knee: [88, 156], foot: [40, 178], knee2: [186, 148], foot2: [150, 172] },
    bones: [["sh", "hand"], ["sh", "hip"], ["hip", "knee"], ["knee", "foot"], ["hip", "knee2"], ["knee2", "foot2"]], head: 13,
  },
  bridge: {
    up: { head: [50, 166], sh: [78, 170], hand: [118, 178], hip: [140, 134], knee: [186, 120], ankle: [204, 178] },
    down: { head: [50, 167], sh: [78, 172], hand: [118, 178], hip: [140, 172], knee: [168, 132], ankle: [204, 178] },
    bones: [["sh", "hand"], ["sh", "hip"], ["hip", "knee"], ["knee", "ankle"]], head: 13,
  },
  deadbug: {
    up: { head: [60, 160], sh: [86, 164], hip: [146, 166], hand: [92, 104], knee: [150, 116], ankle: [196, 116], hand2: [88, 104], knee2: [146, 116], ankle2: [192, 116] },
    down: { head: [60, 160], sh: [86, 164], hip: [146, 166], hand: [36, 150], knee: [196, 152], ankle: [244, 160], hand2: [88, 104], knee2: [146, 116], ankle2: [192, 116] },
    bones: [["sh", "hip"], ["sh", "hand2"], ["hip", "knee2"], ["knee2", "ankle2"], ["sh", "hand"], ["hip", "knee"], ["knee", "ankle"]], head: 13,
  },
  taps: {
    // Plank stays still; one hand lifts to the opposite shoulder and back.
    up: { head: [244, 92], sh: [222, 106], hand: [222, 180], elbow2: [222, 143], hand2: [222, 180], hip: [132, 140], foot: [40, 178] },
    down: { head: [244, 92], sh: [222, 106], hand: [222, 180], elbow2: [250, 140], hand2: [226, 110], hip: [132, 140], foot: [40, 178] },
    bones: [["foot", "hip"], ["hip", "sh"], ["sh", "hand"], ["sh", "elbow2"], ["elbow2", "hand2"]], head: 13,
  },
  burpee: {
    up: BURPEE.stand, down: BURPEE.plank,
    downFrames: [BURPEE.stand, BURPEE.crouch, BURPEE.plank],
    upFrames: [BURPEE.plank, BURPEE.crouch, BURPEE.jump],
    bones: [["sh", "hip"], ["hip", "knee"], ["knee", "ankle"], ["ankle", "toe"], ["sh", "hand"]], head: 13,
  },
  jump: {
    up: { head: [158, 34], sh: [158, 58], hip: [160, 106], knee: [162, 140], ankle: [160, 170], toe: [180, 172], hand: [170, 12] },
    down: { head: [176, 74], sh: [166, 92], hip: [128, 130], knee: [170, 134], ankle: [160, 180], toe: [182, 180], hand: [130, 116] },
    bones: [["sh", "hip"], ["hip", "knee"], ["knee", "ankle"], ["ankle", "toe"], ["sh", "hand"]], head: 13,
  },
  press: {
    up: { head: [150, 46], sh: [150, 72], elbow: [156, 46], hand: [154, 14], hip: [150, 124], knee: [152, 152], ankle: [150, 180], toe: [172, 180] },
    down: { head: [150, 46], sh: [150, 72], elbow: [176, 88], hand: [166, 62], hip: [150, 124], knee: [152, 152], ankle: [150, 180], toe: [172, 180] },
    bones: [["sh", "hip"], ["hip", "knee"], ["knee", "ankle"], ["ankle", "toe"], ["sh", "elbow"], ["elbow", "hand"]], head: 14,
  },
};

const mix = (a: Pt, b: Pt, k: number): Pt => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];

/** A point along several poses: k = 0 → first pose, 1 → last. */
function along(frames: Pose[], k: number): Pose {
  const x = Math.min(1, Math.max(0, k)) * (frames.length - 1);
  const i = Math.min(frames.length - 2, Math.floor(x));
  const a = frames[i], b = frames[i + 1];
  return Object.fromEntries(Object.keys(a).map((key) => [key, mix(a[key], b[key], x - i)]));
}

export function Figure({ name, depth, rising = false, color, className = "h-28 w-full sm:h-40" }: {
  name: string; depth: number; color: string; className?: string;
  /** Coming back up (the "up" phase): multi-step moves follow their up path. */
  rising?: boolean;
}) {
  const move = moveFor(name);
  const def = DEFS[move];
  const P: Pose = def.downFrames && def.upFrames
    ? (rising ? along(def.upFrames, 1 - depth) : along(def.downFrames, depth))
    : Object.fromEntries(Object.keys(def.up).map((k) => [k, mix(def.up[k], def.down[k], depth)]));
  const h = P.head;
  const d = def.bones.map(([a, b]) => `M${P[a][0].toFixed(1)} ${P[a][1].toFixed(1)} L${P[b][0].toFixed(1)} ${P[b][1].toFixed(1)}`).join(" ");
  return (
    <svg viewBox="0 0 300 190" className={className} aria-hidden data-move={move}
      fill="none" stroke={color} strokeWidth={7} strokeLinecap="round" strokeLinejoin="round">
      <line x1={10} y1={183} x2={290} y2={183} stroke="var(--color-line)" strokeWidth={3} />
      <path d={d} />
      <circle cx={h[0]} cy={h[1]} r={def.head} />
      <g stroke="none" fill={color}>
        <circle cx={h[0] - 5} cy={h[1] - 3} r={2.2} /><circle cx={h[0] + 5} cy={h[1] - 3} r={2.2} />
      </g>
      <path d={`M${h[0] - 6} ${h[1] + 4} Q${h[0]} ${h[1] + 10} ${h[0] + 6} ${h[1] + 4}`} strokeWidth={2.5} />
    </svg>
  );
}
