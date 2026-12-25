// Browser test (Playwright) for the beat game (D-85). Run against a fresh Demo-mode server.
// Builds a 24 s class with one "Squats" step at tempo 3·2·1 (4 reps), plays it on a 375 px phone.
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
const silence = () => {
  window.speechSynthesis && (window.speechSynthesis.speak = () => {});
  class Osc { constructor() { this.frequency = { setValueAtTime() {}, exponentialRampToValueAtTime() {} }; } connect(x) { return x; } start() {} stop() {} }
  class Gain { constructor() { this.gain = { setValueAtTime() {}, exponentialRampToValueAtTime() {} }; } connect(x) { return x; } }
  window.AudioContext = class { constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; } createOscillator() { return new Osc(); } createGain() { return new Gain(); } resume() { return Promise.resolve(); } };
};

async function joinAs(browser, code, name) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  await ctx.addInitScript(silence);
  const p = await ctx.newPage(); watch(p, name);
  await p.goto(BASE + '/join?code=' + code);
  await p.getByLabel('Display name').fill(name);
  await p.getByRole('button', { name: 'Join class' }).click();
  await p.waitForURL('**/ready**');
  await p.getByRole('button', { name: "I'm ready" }).click();
  await p.waitForURL('**/play/**');
  return p;
}


(async () => {
  const b = await chromium.launch();
  const hostCtx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await hostCtx.addInitScript(silence);
  const h = await hostCtx.newPage(); watch(h, 'host');
  await h.goto(BASE + '/sign-in?next=/coach');
  await h.getByRole('button', { name: 'Continue as demo coach' }).click();
  await h.waitForURL('**/coach');
  await h.getByRole('button', { name: 'New blank workout' }).click();
  await h.waitForURL('**/coach/workouts/**');
  await h.getByLabel('Workout title').fill('Beat test');
  await h.getByRole('button', { name: /New exercise — Edit details/ }).click();
  await h.getByLabel('Exercise name').fill('Squats');
  await h.getByRole('spinbutton', { name: 'Duration (s)' }).fill('24');
  await h.getByRole('group', { name: 'Beat game' }).getByText('3·2·1').click();
  assert(await h.getByRole('radio', { name: '3·2·1' }).isChecked(), 'tempo 3·2·1 chosen');
  log('builder: "Beat game" tempo 3·2·1 chosen for Squats');

  // Coach preview plays the beat game too.
  await h.getByRole('button', { name: /Preview/ }).first().click();
  await h.getByRole('img', { name: '3 seconds down, 2 pause, 1 up' }).first().waitFor();
  log('coach preview shows the beat lanes');
  await h.getByRole('button', { name: 'Close preview' }).click();

  await h.locator('section[aria-label="Total"]').getByText('0:24 / 50:00').waitFor();
  await h.getByRole('button', { name: 'Publish' }).click();
  await h.getByRole('button', { name: 'Open class' }).click();
  await h.waitForURL('**/coach/class/**');
  const code = (await h.locator('p[dir=ltr]').first().textContent()).trim();
  const A = await joinAs(b, code, 'Squatter');
  await h.getByText('1 athlete joined').waitFor({ timeout: 5000 });
  await h.getByRole('button', { name: 'Start class' }).click();

  const lanes = A.getByRole('img', { name: '3 seconds down, 2 pause, 1 up' });
  await lanes.waitFor({ timeout: 5000 });
  await A.locator('p[aria-live=polite]', { hasText: /^Down$/ }).waitFor();
  log('athlete: three lanes (down · pause · up) and "Down" at the start');
  if (process.env.SHOTS_DIR) await A.screenshot({ path: process.env.SHOTS_DIR + 'beat-phone.png' });
  const gap = await A.evaluate(() => document.querySelector('footer').getBoundingClientRect().top - document.querySelector('main svg[viewBox="0 0 300 190"]').getBoundingClientRect().bottom);
  assert(gap >= 0, 'figure must sit above the bottom buttons, gap ' + gap);
  log('figure sits fully above the bottom buttons at 375×812 (gap', Math.round(gap), 'px)');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'beat-down.png' });
  await A.locator('p[aria-live=polite]', { hasText: /^Pause$/ }).waitFor({ timeout: 5000 });
  log('"Pause" after 3 s');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'beat-hold.png' });
  await A.locator('p[aria-live=polite]', { hasText: /^Up$/ }).waitFor({ timeout: 4000 });
  log('"Up" after 5 s');
  await A.getByLabel('1 of 4 reps').waitFor({ timeout: 4000 });
  log('rep counter reaches 1 / 4 after one 6 s cycle');
  // Notes are see-through tints until they reach the line (then they light up, D-100).
  const bg = await lanes.locator('div.absolute.rounded-2xl:not([data-lit])').first().evaluate(e => getComputedStyle(e).backgroundColor);
  assert(/rgba\(.+, 0\.\d+\)/.test(bg), 'notes are translucent, got ' + bg);
  log('notes are translucent:', bg);
  assert(await overflow(A) === 0, 'beat game fits 375 px');

  // Arabic, RTL, no clipping
  await A.context().addCookies([{ name: 'fq_locale', value: 'ar', url: BASE }]);
  await A.reload();
  await A.waitForFunction(() => document.documentElement.dir === 'rtl');
  await A.getByRole('img', { name: '3 ثوانٍ للأسفل، 2 ثبات، 1 للأعلى' }).waitFor({ timeout: 5000 });
  const clipped = await A.evaluate(() => [...document.querySelectorAll('h1,h2,p,button,span')].filter(e => !e.matches('[class*=sr-only]') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map(e => e.textContent.slice(0, 30)));
  assert(await overflow(A) === 0, 'Arabic beat game fits 375 px');
  assert(clipped.length === 0, 'no clipped text: ' + clipped.join(' | '));
  log('Arabic: RTL lanes, no overflow, no clipped text');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'beat-ar.png' });

  // Finish: all 4 reps, then "Breathe" and the summary.
  await A.waitForURL('**/summary', { timeout: 30000 });
  log('class ran to the end and the summary opened');
  await b.close();
  const real = errors.filter(e => !/ERR_TUNNEL_CONNECTION_FAILED|raw\.githubusercontent/.test(e));
  if (real.length) { console.log('console errors:', real); process.exit(1); }
  log('no console errors');
})().catch(e => { console.error(e); console.log('console errors:', errors); process.exit(1); });
