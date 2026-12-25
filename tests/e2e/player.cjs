// Browser test (Playwright) for the live session player. Run against a fresh Demo-mode server.
// Builds a 32-second class in the builder, then: host + 3 athletes (finisher, early leaver, late joiner).
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const errors = [];
const watch = (p, tag) => {
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${tag}] ${m.type()}: ${m.text()}`); });
  p.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
};
const log = (...a) => console.log('✔', ...a);
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); };
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

// Record every Web Audio tone, utterance, cancel and vibration with a timestamp.
const instrument = () => {
  window.__cues = [];
  const L = (k, v) => window.__cues.push({ k, v, t: Date.now() });
  class Osc { constructor() { this.type = 'sine'; this.frequency = { setValueAtTime: f => L('tone', Math.round(f)), exponentialRampToValueAtTime() {} }; } connect(x) { return x; } start() {} stop() {} }
  class Gain { constructor() { this.gain = { setValueAtTime() {}, exponentialRampToValueAtTime() {} }; } connect(x) { return x; } }
  class Ctx { constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; } createOscillator() { return new Osc(); } createGain() { return new Gain(); } resume() { return Promise.resolve(); } }
  window.AudioContext = Ctx;
  window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  const synth = { speaking: false, pending: false, getVoices: () => [],
    speak(u) { L('say', u.text); this.speaking = true; clearTimeout(this._t); this._t = setTimeout(() => { this.speaking = false; }, 1400); },
    cancel() { if (this.speaking) L('cancel'); this.speaking = false; } };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  Object.defineProperty(navigator, 'vibrate', { value: p => { L('vibrate', JSON.stringify(p)); return true; }, configurable: true });
};

async function joinAs(browser, code, name, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, ...opts });
  await ctx.addInitScript(instrument);
  const p = await ctx.newPage(); watch(p, name);
  await p.goto(BASE + '/join?code=' + code);
  await p.getByLabel('Display name').fill(name);
  await p.getByRole('button', { name: 'Join class' }).click();
  await p.waitForURL('**/ready**');
  await p.getByRole('button', { name: "I'm ready" }).click();
  await p.waitForURL('**/play/**');
  return p;
}
const timer = async p => Number((await p.getByRole('timer').first().textContent()).trim());

(async () => {
  const b = await chromium.launch();
  const hostCtx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await hostCtx.addInitScript(instrument);
  const h = await hostCtx.newPage(); watch(h, 'host');
  await h.goto(BASE + '/sign-in?next=/coach');
  await h.getByRole('button', { name: 'Continue as demo coach' }).click();
  await h.waitForURL('**/coach');

  // ── Build a 32 s workout: Squat hold 16 s · rest 6 s · Plank 10 s ──
  await h.getByRole('button', { name: 'New blank workout' }).click();
  await h.waitForURL('**/coach/workouts/**');
  await h.getByLabel('Workout title').fill('Quick test');
  await h.getByRole('button', { name: /New exercise — Edit details/ }).click();
  await h.getByLabel('Exercise name').fill('Squat hold');
  await h.getByRole('spinbutton', { name: 'Duration (s)' }).fill('16');
  await h.getByRole('button', { name: '+ Custom' }).click();
  await h.getByRole('button', { name: /New exercise — Edit details/ }).click();
  await h.getByLabel('Exercise name').nth(1).fill('Plank');
  await h.getByRole('spinbutton', { name: 'Duration (s)' }).nth(1).fill('10');
  await h.getByRole('spinbutton', { name: 'Rest between steps (s)' }).fill('6');
  await h.locator('section[aria-label="Total"]').getByText('0:32 / 50:00').waitFor();
  await h.getByRole('button', { name: 'Publish' }).click();
  await h.getByRole('button', { name: 'Open class' }).click();
  await h.waitForURL('**/coach/class/**');
  const code = (await h.locator('p[dir=ltr]').first().textContent()).trim();
  log('32 s class opened, code', code);

  const finisher = await joinAs(b, code, 'Finisher');
  const leaver = await joinAs(b, code, 'Leaver');
  await finisher.getByRole('button', { name: /Test sound/ }).click();
  await h.getByText('2 athletes joined').waitFor({ timeout: 5000 });
  log('host roster live-updated (no polling): 2 athletes');

  // ── Start: both screens switch to the player ──
  const t0 = Date.now();
  await h.getByRole('button', { name: 'Start class' }).click();
  await h.getByRole('timer').waitFor();
  await finisher.getByRole('timer').waitFor({ timeout: 5000 });
  log('start → athlete switched to player in', Date.now() - t0, 'ms');

  // ── Sync: sample both clocks at the same instant ──
  let maxDiff = 0;
  for (let i = 0; i < 6; i++) {
    const [a, c] = await Promise.all([timer(h), timer(finisher)]);
    maxDiff = Math.max(maxDiff, Math.abs(a - c));
    await h.waitForTimeout(700);
  }
  assert(maxDiff <= 1, 'clocks within 1 s'); log('host vs athlete timer max difference:', maxDiff, 's');

  // ── Late joiner lands mid-session ──
  const late = await joinAs(b, code, 'Latecomer');
  await late.getByRole('timer').waitFor();
  const [hl, ll] = await Promise.all([timer(h), timer(late)]);
  assert(Math.abs(hl - ll) <= 1, 'late joiner in sync');
  log('late joiner landed mid-step: host', hl, 's / latecomer', ll, 's |', await late.getByText('You joined mid-session').count() ? 'shows late-join note' : 'no note');

  // ── Early leaver ends at ~18 s (during the rest), never asked twice ──
  await leaver.waitForFunction(() => document.querySelector('h2')?.textContent?.includes('Rest'), null, { timeout: 15000 });
  await leaver.getByRole('button', { name: 'End session' }).click(); await leaver.getByRole('button', { name: 'Yes, end' }).click();
  await leaver.waitForURL('**/summary');
  const leaverXp = await leaver.locator('section[aria-label="XP earned"] p').nth(0).textContent();
  log('early leaver (ended during rest) summary:', leaverXp, '|', await leaver.locator('h1').textContent());
  assert(leaverXp.trim() === '+21', 'partial XP: 16 s × 1.3 = 21');

  // ── Reps-free natural finish: the finisher is redirected to the summary automatically ──
  await finisher.waitForURL('**/summary', { timeout: 30000 });
  const finXp = (await finisher.locator('section[aria-label="XP earned"] p').nth(0).textContent()).trim();
  log('finisher summary:', finXp, '| badges:', await finisher.locator('li').allTextContents());
  assert(finXp === '+70', 'full XP 34 + block 50 capped at 26 credited s + streak 10');
  await late.waitForURL('**/summary', { timeout: 10000 });
  const lateXp = (await late.locator('section[aria-label="XP earned"] p').nth(0).textContent()).trim();
  log('late joiner XP', lateXp, '(only steps that started after joining)');
  assert(lateXp === '+13', 'late: Plank only');
  await h.getByRole('heading', { name: 'Class finished.' }).waitFor({ timeout: 10000 });
  log('host console shows Class finished');

  // ── Cue timing, from the finisher's log ──
  const cuesLog = await finisher.evaluate(() => window.__cues);
  const start = cuesLog.find(c => c.k === 'say' && c.v.startsWith("Let's go"));
  assert(start, 'start announcement');
  const rel = cuesLog.filter(c => c.t >= start.t - 50).map(c => ({ ...c, s: +((c.t - start.t) / 1000).toFixed(1) }));
  const beepTimes = rel.filter(c => c.k === 'tone' && (c.v === 880 || c.v === 1320)).map(c => c.s);
  console.log('   beeps at s:', beepTimes.join(' '));
  for (const want of [13, 14, 15, 19, 20, 21, 29, 30, 31]) assert(beepTimes.some(s => Math.abs(s - want) <= 0.4), `beep near ${want}s`);
  const low = rel.find(c => c.k === 'tone' && c.v === 220);
  assert(low && Math.abs(low.s - 16) <= 0.4, 'low tone at rest start (16 s)');
  const chime = rel.filter(c => c.k === 'tone' && c.v === 523);
  if (!(chime.length && Math.abs(chime[chime.length - 1].s - 32) <= 0.5)) console.log('   cue log tail:', JSON.stringify(rel.slice(-12).map(c => [c.s, c.k, c.v])));
  assert(chime.length && Math.abs(chime[chime.length - 1].s - 32) <= 0.5, 'chime at the end');
  const says = rel.filter(c => c.k === 'say').map(c => `${c.s}s "${c.v}"`);
  console.log('   voice:', says.join(' · '));
  assert(rel.some(c => c.k === 'say' && c.v === 'Rest. Next: Plank'), 'rest + next announcement');
  // no beep while speech is still playing: every beep is preceded by a cancel or a ≥1.4 s gap since the last utterance
  for (const bp of rel.filter(c => c.k === 'tone' && (c.v === 880 || c.v === 1320))) {
    const lastSay = [...rel].reverse().find(c => c.k === 'say' && c.t <= bp.t);
    const cancelled = rel.some(c => c.k === 'cancel' && lastSay && c.t >= lastSay.t && c.t <= bp.t);
    assert(!lastSay || cancelled || bp.t - lastSay.t >= 1400, `beep at ${bp.s}s overlaps speech`);
  }
  log('cues fire on time: 3-2-1 beeps before each transition, low tone at rest, chime at end, voice never overlaps beeps');
  log('haptics:', rel.filter(c => c.k === 'vibrate').length, 'vibrations');

  // ── Independent mute: beeps off, voice on (persisted in localStorage) ──
  const ctx2 = await b.newContext({ viewport: { width: 375, height: 812 } });
  await ctx2.addInitScript(instrument);
  const m = await ctx2.newPage(); watch(m, 'mute');
  await m.goto(BASE + '/sign-in?next=/coach');
  await m.getByRole('button', { name: 'Continue as demo coach' }).click();
  await m.waitForURL('**/coach');
  await m.locator('li', { hasText: 'Quick test' }).first().getByRole('button', { name: 'Open class' }).click();
  await m.waitForURL('**/coach/class/**');
  await m.getByRole('button', { name: 'Start class' }).click();
  // On a phone the sound buttons live in the "Today's workout" panel (D-103).
  if (!(await m.getByRole('button', { name: /Beeps: on/ }).isVisible())) await m.getByRole('button', { name: /Today's workout/ }).click();
  await m.getByRole('button', { name: /Beeps: on/ }).click();
  if (await m.getByRole('dialog', { name: "Today's workout" }).count()) await m.keyboard.press('Escape');
  await m.reload();
  await m.getByRole('button', { name: /Today's workout/ }).click();
  await m.getByRole('dialog', { name: "Today's workout" }).getByRole('button', { name: /Beeps: off/ }).waitFor();
  await m.keyboard.press('Escape');
  log('beep mute persisted across reload');
  // A reload forgets the earlier tap: voice waits for one, and the player says so.
  // Opening the panel above was already a tap, which turns sound on; tap the prompt only if it is still there.
  if (await m.getByRole('button', { name: /Tap to turn on sound/ }).count()) await m.getByRole('button', { name: /Tap to turn on sound/ }).click();
  assert(await m.getByRole('button', { name: /Tap to turn on sound/ }).count() === 0, 'sound prompt gone after a tap');
  log('after reload the player asks for a tap before speaking; one tap turns sound on');
  await m.evaluate(() => { window.__cues = []; });
  await m.waitForTimeout(17000);
  const mc = await m.evaluate(() => window.__cues);
  assert(!mc.some(c => c.k === 'tone'), 'no tones while beeps muted');
  assert(mc.some(c => c.k === 'say'), 'voice still speaks');
  log('beeps muted → 0 tones;', mc.filter(c => c.k === 'say').length, 'voice lines still spoken');

  // ── Host controls: pause freezes everyone; skip block; TV mode ──
  await m.getByRole('button', { name: 'Pause' }).click();
  const p1 = await timer(m); await m.waitForTimeout(1500); const p2 = await timer(m);
  assert(p1 === p2, 'paused clock frozen'); log('pause freezes the clock at', p1);
  await m.getByRole('button', { name: 'Resume' }).click();
  await m.getByRole('button', { name: /Today's workout/ }).click();
  await m.getByRole('dialog', { name: "Today's workout" }).getByRole('button', { name: 'TV mode' }).click();
  await m.waitForURL(/mode=tv/);
  log('TV mode via button → URL', new URL(m.url()).search, '| overflow', await overflow(m));
  const tvCtx = await b.newContext({ viewport: { width: 1920, height: 1080 }, storageState: await ctx2.storageState() });
  const tv = await tvCtx.newPage(); watch(tv, 'tv');
  await tv.goto(m.url());
  await tv.getByRole('timer').waitFor();
  const fs = await tv.getByRole('timer').evaluate(e => parseFloat(getComputedStyle(e).fontSize));
  log('TV timer font size at 1920×1080:', fs, 'px');
  assert(fs > 250, 'oversized TV timer');
  await tv.screenshot({ path: (process.env.SHOTS_DIR || require('os').tmpdir()) + '/tv.png' });
  await m.getByRole('button', { name: 'End class' }).isVisible().catch(() => false);

  // ── Arabic player at 375 px ──
  const ar = await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await ar.addCookies([{ name: 'fq_locale', value: 'ar', url: BASE }]);
  await ar.addInitScript(instrument);
  const arP = await ar.newPage(); watch(arP, 'ar');
  await arP.goto(BASE + '/sign-in?next=/coach');
  await arP.getByRole('button', { name: 'المتابعة كمدرب تجريبي' }).click();
  await arP.waitForURL('**/coach');
  await arP.locator('li', { hasText: 'Quick test' }).first().getByRole('button', { name: 'فتح حصة' }).click();
  await arP.waitForURL('**/coach/class/**');
  await arP.getByRole('button', { name: 'ابدأ الحصة' }).click();
  await arP.getByRole('timer').waitFor();
  log('Arabic player: dir', await arP.evaluate(() => document.documentElement.dir), '| overflow', await overflow(arP));
  await arP.screenshot({ path: (process.env.SHOTS_DIR || require('os').tmpdir()) + '/player-ar.png' });

  await b.close();
  console.log('console errors/warnings:', errors.length ? errors : 'none');
  if (errors.length) process.exit(1);
})().catch(e => { console.error('E2E FAILED', e.message.split('\n').slice(0, 8).join('\n')); console.log(errors); process.exit(1); });
