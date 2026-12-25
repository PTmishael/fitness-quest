import { libraryImage } from "./exerciseLibrary";
import { defaultTempoFor, repsDurationS } from "./tempo";
import type { BlockKind, Intensity, Locale, StepType, Workout, WorkoutBlock, WorkoutStep } from "./types";

/**
 * Default "Fitness Quest" 50:00 template:
 *   Warm-up 8:00 · Skill 10:00 · Arena I–III 3 × 6:40 (= Main 20:00) · Finisher 7:00 · Cool-down 5:00
 * This is DATA, authored once in both languages; the builder's template
 * generator instantiates it in the coach's locale and everything downstream
 * (timeline, player, scoring) reads it from the workout — nothing is hard-coded.
 */
type T = [en: string, ar: string];
interface StepSeed {
  n: T; e: string; /** Free Exercise DB id → photos (exerciseLibrary.ts) */ lib?: string; t?: StepType; d: number; reps?: number; i: Intensity;
  cue: T; safety?: T; alt?: T; eq?: string[]; rule?: T;
  /** Beat game tempo: seconds down, pause, up (D-85). */ tp?: [number, number, number, number?];
}
interface BlockSeed { kind: BlockKind; title: T; framing: T; rounds: number; rest: number; steps: StepSeed[] }

const none: T = ["", ""];

export const TEMPLATE: BlockSeed[] = [
  {
    kind: "warmup", title: ["Boot sequence", "تسلسل الإقلاع"], rounds: 1, rest: 0,
    framing: ["Mobility quests — tap to confirm you're ready", "مهام الحركة — اضغط لتأكيد جاهزيتك"],
    steps: [
      { n: ["Neck & shoulder rolls", "تدوير الرقبة والكتفين"], e: "🌀", lib: "Shoulder_Circles", d: 45, i: "easy", cue: ["Slow circles, breathe out", "دوائر بطيئة، أخرج النفس"] },
      { n: ["Arm circles", "دوائر الذراعين"], e: "🔄", lib: "Arm_Circles", d: 45, i: "easy", cue: ["Small to big", "من الصغير إلى الكبير"] },
      { n: ["Hip circles", "دوائر الورك"], e: "⭕", lib: "Standing_Hip_Circles", d: 45, i: "easy", cue: ["Hands on hips, smooth", "اليدان على الورك، بانسيابية"] },
      { n: ["March in place", "المشي في المكان"], e: "🚶", d: 60, i: "easy", cue: ["Lift the knees, swing the arms", "ارفع الركبتين وحرّك الذراعين"] },
      { n: ["Leg swings", "أرجحة الساقين"], e: "🦵", d: 60, i: "easy", cue: ["30 s each side, hold a wall", "30 ثانية لكل جهة، استند إلى الجدار"] },
      { n: ["Inchworm walk-outs", "مشي الدودة"], e: "🐛", lib: "Inchworm", d: 60, i: "medium", cue: ["Soft knees, walk hands out", "ركبتان مرنتان، امشِ بيديك للأمام"], safety: ["Bend knees as much as you need", "اثنِ ركبتيك قدر ما تحتاج"] },
      { n: ["World's greatest stretch", "أفضل تمدد"], e: "🌍", lib: "Worlds_Greatest_Stretch", d: 60, i: "easy", cue: ["Lunge, elbow to instep, rotate", "طعنة، الكوع نحو القدم، ثم دوران"] },
      { n: ["Jumping jacks", "القفز المفتوح"], e: "⭐", lib: "Star_Jump", d: 45, i: "medium", cue: ["Light on your feet", "خفيف على قدميك"], alt: ["Step jacks — step out side to side", "خطوات جانبية بدل القفز"] },
      { n: ["Readiness squats", "قرفصاء الجاهزية"], e: "✅", lib: "Bodyweight_Squat", d: 60, i: "easy", cue: ["Tap READY when your body feels warm", "اضغط «جاهز» عندما يشعر جسمك بالدفء"], rule: ["Tap to confirm readiness", "اضغط لتأكيد الجاهزية"] },
    ],
  },
  {
    kind: "skill", title: ["Training montage", "مونتاج التدريب"], rounds: 1, rest: 30,
    framing: ["Slow-motion cues — own the form", "إرشادات بالحركة البطيئة — أتقن الأداء"],
    steps: [
      { n: ["Squat pattern", "نمط القرفصاء"], e: "🏋️", lib: "Bodyweight_Squat", t: "reps", reps: 10, tp: [3, 2, 1, 2], d: 75, i: "medium", cue: ["3 s down, chest proud", "3 ثوانٍ للأسفل، الصدر مرفوع"], safety: ["Knees track over toes", "الركبتان باتجاه أصابع القدم"] },
      { n: ["Hip hinge", "مفصلة الورك"], e: "📐", d: 75, i: "medium", cue: ["Push hips back, flat back", "ادفع الورك للخلف، ظهر مستقيم"] },
      { n: ["Push-up", "الضغط"], e: "💪", lib: "Pushups", t: "reps", reps: 12, tp: [2, 1, 1, 2], d: 75, i: "medium", cue: ["Body in one line", "الجسم في خط واحد"], alt: ["Incline push-up on a bench or wall", "ضغط مائل على مقعد أو جدار"] },
      { n: ["Reverse lunge", "الطعنة الخلفية"], e: "↩️", d: 75, i: "medium", cue: ["Step back, tall torso", "خطوة للخلف، جذع منتصب"] },
      { n: ["Dead bug", "تمرين الحشرة"], e: "🐞", lib: "Dead_Bug", d: 75, i: "easy", cue: ["Low back stays down", "أسفل الظهر ملامس للأرض"] },
      { n: ["Plank hold", "ثبات البلانك"], e: "🧱", lib: "Plank", t: "hold", d: 75, i: "medium", cue: ["Squeeze glutes, breathe", "شدّ الأرداف، تنفّس"], alt: ["Plank on knees", "بلانك على الركبتين"] },
    ],
  },
  {
    kind: "main", title: ["Arena I · Legs", "الحلبة ١ · الأرجل"], rounds: 2, rest: 10,
    framing: ["Timed rounds — every rep scores", "جولات مؤقتة — كل تكرار يُحتسب"],
    steps: [
      { n: ["Goblet squat", "قرفصاء الكأس"], e: "🏆", lib: "Goblet_Squat", tp: [3, 2, 1, 2], d: 45, i: "medium", cue: ["Weight in heels", "الوزن على الكعبين"], eq: ["dumbbell"] },
      { n: ["Alternating lunges", "طعنات متبادلة"], e: "🦿", lib: "Bodyweight_Walking_Lunge", d: 40, i: "medium", cue: ["Front knee stays stacked", "الركبة الأمامية فوق الكاحل"] },
      { n: ["Squat jumps", "قفز القرفصاء"], e: "🚀", lib: "Freehand_Jump_Squat", d: 45, i: "hard", cue: ["Land soft and quiet", "اهبط بنعومة وهدوء"], alt: ["Tempo squats, rise to toes", "قرفصاء بطيئة مع الارتفاع على الأصابع"], rule: ["Power-up: match the coach's pace for bonus", "قوة إضافية: جارِ إيقاع المدرب"] },
      { n: ["Glute bridge", "جسر الأرداف"], e: "🌉", lib: "Butt_Lift_Bridge", d: 35, i: "medium", cue: ["Squeeze at the top", "اضغط في الأعلى"] },
    ],
  },
  {
    kind: "main", title: ["Arena II · Push & core", "الحلبة ٢ · الدفع والجذع"], rounds: 2, rest: 10,
    framing: ["Hold the line — score the rounds", "حافظ على الخط — اكسب الجولات"],
    steps: [
      { n: ["Push-ups", "تمارين الضغط"], e: "💥", lib: "Pushups", t: "reps", reps: 9, tp: [2, 0, 1, 2], d: 45, i: "medium", cue: ["Elbows at 45°", "المرفقان بزاوية 45°"], alt: ["Incline or knee push-ups", "ضغط مائل أو على الركبتين"] },
      { n: ["Mountain climbers", "متسلق الجبال"], e: "⛰️", lib: "Mountain_Climbers", d: 40, i: "hard", cue: ["Hips level, drive knees", "الورك مستوٍ، ادفع الركبتين"], alt: ["Slow step-in climbers", "متسلق بطيء بخطوات"] },
      { n: ["Plank shoulder taps", "لمس الكتف في البلانك"], e: "👋", d: 45, i: "medium", cue: ["Wide feet, no rocking", "قدمان متباعدتان، دون تمايل"] },
      { n: ["Burpees", "البيربي"], e: "🔥", t: "reps", reps: 9, d: 35, i: "hard", cue: ["Chest down, explode up", "الصدر للأسفل ثم انطلق"], alt: ["Step-back burpee, no jump", "بيربي بخطوات دون قفز"] },
    ],
  },
  {
    kind: "main", title: ["Arena III · Full body", "الحلبة ٣ · الجسم كامل"], rounds: 2, rest: 10,
    framing: ["Final arena — power-ups unlocked", "الحلبة الأخيرة — القوى الإضافية متاحة"],
    steps: [
      { n: ["Kettlebell swings", "أرجحة الكيتل بل"], e: "🔔", lib: "One-Arm_Kettlebell_Swings", d: 45, i: "hard", cue: ["Snap the hips", "اندفاع من الورك"], eq: ["kettlebell"], alt: ["Hip hinge with a backpack", "مفصلة الورك بحقيبة ظهر"] },
      { n: ["Skater hops", "قفزات المتزلج"], e: "⛸️", d: 40, i: "hard", cue: ["Stick each landing", "ثبّت كل هبوط"], alt: ["Lateral step & reach", "خطوة جانبية مع مدّ الذراع"] },
      { n: ["Bent-over rows", "التجديف المنحني"], e: "🚣", lib: "Bent_Over_Two-Dumbbell_Row", t: "reps", reps: 8, d: 45, i: "medium", cue: ["Pull elbows to pockets", "اسحب المرفقين نحو الجيوب"], eq: ["dumbbell"] },
      { n: ["High knees", "رفع الركبتين"], e: "⚡", d: 35, i: "hard", cue: ["Quick feet, tall chest", "أقدام سريعة، صدر مرفوع"], alt: ["Marching knees", "رفع الركبتين بالمشي"] },
    ],
  },
  {
    kind: "finisher", title: ["Boss round", "جولة الزعيم"], rounds: 1, rest: 15,
    framing: ["Escalating phases — defeat the boss", "مراحل متصاعدة — اهزم الزعيم"],
    steps: [
      { n: ["Phase 1 · Fast feet", "المرحلة ١ · أقدام سريعة"], e: "👟", d: 40, i: "medium", cue: ["Warm up the engine", "سخّن المحرك"] },
      { n: ["Phase 2 · Jump lunges", "المرحلة ٢ · طعنات بالقفز"], e: "🦘", lib: "Split_Jump", d: 50, i: "hard", cue: ["Switch in the air", "بدّل في الهواء"], alt: ["Alternating reverse lunges", "طعنات خلفية متبادلة"] },
      { n: ["Phase 3 · Burpees", "المرحلة ٣ · بيربي"], e: "🔥", t: "reps", reps: 14, d: 55, i: "hard", cue: ["Steady pace beats sprinting", "الإيقاع الثابت أفضل من الاندفاع"], alt: ["Step-back burpee, no jump", "بيربي بخطوات دون قفز"] },
      { n: ["Phase 4 · Plank jacks", "المرحلة ٤ · بلانك بالقفز"], e: "✴️", d: 60, i: "hard", cue: ["Hips stay low", "الورك منخفض"], alt: ["Plank step-outs", "بلانك مع خطوات جانبية"] },
      { n: ["Phase 5 · Squat hold", "المرحلة ٥ · ثبات القرفصاء"], e: "🪑", t: "hold", d: 65, i: "hard", cue: ["Sit into the invisible chair", "اجلس على الكرسي الخفي"], safety: ["Rise higher if knees complain", "ارتفع قليلًا إن شعرت بالركبتين"] },
      { n: ["Final stand · Max effort", "المواجهة الأخيرة · أقصى جهد"], e: "👑", d: 75, i: "hard", cue: ["Your pace, your max", "إيقاعك، أقصى ما لديك"], alt: ["Fast squats, no jumping", "قرفصاء سريعة دون قفز"], rule: ["Boss HP drains with the timer", "طاقة الزعيم تنفد مع المؤقت"] },
    ],
  },
  {
    kind: "cooldown", title: ["Landing", "الهبوط"], rounds: 1, rest: 0,
    framing: ["Breathe with the circle", "تنفّس مع الدائرة"],
    steps: [
      { n: ["Breathing circle", "دائرة التنفس"], e: "🫁", d: 61, i: "easy", cue: ["In as it grows, out as it shrinks", "شهيق مع الاتساع، زفير مع الانكماش"] },
      { n: ["Child's pose", "وضعية الطفل"], e: "🧘", lib: "Childs_Pose", d: 60, i: "easy", cue: ["Let the floor hold you", "دع الأرض تحملك"] },
      { n: ["Hamstring stretch", "تمدد العضلة الخلفية"], e: "🦵", lib: "Hamstring_Stretch", d: 60, i: "easy", cue: ["Soft bend, no bouncing", "انحناء خفيف دون ارتداد"] },
      { n: ["Hip flexor stretch", "تمدد عضلات الورك"], e: "🧎", lib: "Kneeling_Hip_Flexor", d: 60, i: "easy", cue: ["30 s each side", "30 ثانية لكل جهة"] },
      { n: ["Box breathing", "التنفس المربع"], e: "⬜", d: 60, i: "easy", cue: ["4 in · 4 hold · 4 out · 4 hold", "4 شهيق · 4 حبس · 4 زفير · 4 حبس"] },
    ],
  },
];

/** High impact = flagged by having an alt + hard intensity (or any jump). Kept explicit in data. */
function isHighImpact(s: StepSeed) {
  return Boolean(s.alt) && s.i === "hard";
}

export function instantiateTemplate(
  locale: Locale,
  newId: () => string,
): Pick<Workout, "blocks"> & { title: string; description: string } {
  const L = locale === "ar" ? 1 : 0;
  const blocks: WorkoutBlock[] = TEMPLATE.map((b) => ({
    id: newId(), kind: b.kind, title: b.title[L], gameFraming: b.framing[L],
    rounds: b.rounds, restBetweenStepsSeconds: b.rest,
    steps: b.steps.map<WorkoutStep>((s) => {
      const tempo = s.tp ? { down: s.tp[0], hold: s.tp[1], up: s.tp[2], ...(s.tp[3] ? { rest: s.tp[3] } : {}) } : defaultTempoFor(s.n[0], b.kind, s.t ?? "time");
      return {
      id: newId(), name: s.n[L], mediaUrl: s.lib ? libraryImage(s.lib) : null, emoji: s.e, type: s.t ?? "time",
      // Reps set their own time (D-112); the English name picks the pace so both languages match.
      durationSeconds: s.t === "reps" && s.reps ? repsDurationS(s.n[0], s.reps, tempo) : s.d, targetReps: s.reps ?? null, intensity: s.i,
      isHighImpact: isHighImpact(s), coachingCue: s.cue[L], safetyNote: (s.safety ?? none)[L],
      lowImpactAlternative: s.alt ? s.alt[L] : null, equipment: s.eq ?? [], gameRule: s.rule ? s.rule[L] : null,
      tempo,
      side: null,
      };
    }),
  }));
  return {
    title: L ? "فيتنس كويست · ٥٠ دقيقة" : "Fitness Quest · 50",
    description: L ? "إحماء، مهارة، ثلاث حلبات، جولة الزعيم، ثم هبوط هادئ." : "Warm-up, skill, three arenas, a boss round and a calm landing.",
    blocks,
  };
}
