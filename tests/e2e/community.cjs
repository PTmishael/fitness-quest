// Browser test (Playwright) for slice 5: live leaderboards, pinned own row,
// weekly challenge, friends with consent, privacy, history, Arabic/RTL.
// Needs a FRESH Demo-mode server (exactly the 6 seeded athletes on the board), so `npm run e2e` runs it first.
const { chromium } = require('playwright');
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const SHOTS = process.env.SHOTS_DIR || '/tmp/';
const errors = [];
const watch = (p, tag) => {
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${tag}] ${m.type()}: ${m.text()}`); });
  p.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
};
const log = (...a) => console.log('✔', ...a);
const assert = (c, m) => { if (!c) throw new Error('ASSERT: ' + m); };
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const silence = () => {
  class Osc { constructor() { this.frequency = { setValueAtTime() {}, exponentialRampToValueAtTime() {} }; } connect(x) { return x; } start() {} stop() {} }
  class Gain { constructor() { this.gain = { setValueAtTime() {}, exponentialRampToValueAtTime() {} }; } connect(x) { return x; } }
  window.AudioContext = class { constructor() { this.currentTime = 0; this.state = 'running'; this.destination = {}; } createOscillator() { return new Osc(); } createGain() { return new Gain(); } resume() { return Promise.resolve(); } };
};
const phone = { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true };
async function joinAs(browser, code, name) {
  const ctx = await browser.newContext(phone);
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
const boardNames = async p => (await p.locator('ol li').allTextContents()).map(s => s.replace(/\s+/g, ' ').trim());
const has = async (p, name) => (await boardNames(p)).some(s => s.includes(name));

(async () => {
  const b = await chromium.launch();
  const hc = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await hc.addInitScript(silence);
  const h = await hc.newPage(); watch(h, 'host');
  await h.goto(BASE + '/sign-in?next=/coach');
  await h.getByRole('button', { name: 'Continue as demo coach' }).click();
  await h.waitForURL('**/coach');

  // ── A watcher (logged-out visitor) keeps the public board open the whole time ──
  const wc = await b.newContext(phone);
  const w = await wc.newPage(); watch(w, 'watcher');
  await w.goto(BASE + '/community?tab=all');
  const seeded = await boardNames(w);
  log('All time board (seeded):', seeded.length, 'rows | #1', seeded[0]);
  assert(seeded.length === 6, 'expected the six seeded athletes only: run this suite first, on a fresh Demo-mode server');
  assert(await w.getByText(/Finish 3 sessions this week|Move for 120 minutes this week|Earn 2,500 XP this week/).count() === 1, 'weekly challenge shown');
  assert(await overflow(w) === 0, 'community fits 375 px');
  await w.screenshot({ path: SHOTS + 'community.png', fullPage: true });

  // ── Quick 16 s class: four finishers + one early leaver ──
  await h.getByRole('button', { name: 'New blank workout' }).click();
  await h.waitForURL('**/coach/workouts/**');
  await h.getByLabel('Workout title').fill('Board test');
  await h.getByRole('button', { name: /New exercise — Edit details/ }).click();
  await h.getByLabel('Exercise name').fill('Plank');
  await h.getByRole('spinbutton', { name: 'Duration (s)' }).fill('16');
  await h.locator('section[aria-label="Total"]').getByText('0:16 / 50:00').waitFor();
  await h.getByRole('button', { name: 'Publish' }).click();
  await h.getByRole('button', { name: 'Open class' }).click();
  await h.waitForURL('**/coach/class/**');
  const code = (await h.locator('p[dir=ltr]').first().textContent()).trim();
  const names = ['Ana', 'Bilal', 'Chen', 'Dana', 'Eli'];
  const P = {};
  for (const n of names) P[n] = await joinAs(b, code, n);
  await h.getByText('5 athletes joined').waitFor({ timeout: 5000 });
  await h.getByRole('button', { name: 'Start class' }).click();
  await P.Eli.getByRole('timer').first().waitFor();
  await P.Eli.waitForTimeout(2000);
  await P.Eli.getByRole('button', { name: 'End session' }).click(); await P.Eli.getByRole('button', { name: 'Yes, end' }).click();   // 0 XP: not on the board
  await P.Eli.waitForURL('**/summary');

  // ── Live: the watcher's page updates without a reload when the class finishes ──
  for (const n of names.slice(0, 4)) await P[n].waitForURL('**/summary', { timeout: 30000 });
  const t0 = Date.now();
  await w.waitForFunction(() => document.querySelectorAll('ol li').length >= 10, null, { timeout: 8000 });
  log('watcher board updated live (no reload)', Date.now() - t0, 'ms after the last summary loaded →', (await boardNames(w)).length, 'rows');
  assert(await has(w, 'Ana') && await has(w, 'Dana'), 'new finishers on the public board');
  assert(!(await has(w, 'Eli')), 'zero-XP run not ranked');

  // ── Pinned own row: make the board > 10 with one more low-XP finisher ──
  // Eli has 0 XP; give a new runner a small score so they rank 11th → pinned.
  await h.goto(BASE + '/coach');
  await h.locator('li', { hasText: 'Board test' }).first().getByRole('button', { name: 'Open class' }).click();
  await h.waitForURL('**/coach/class/**');
  const code2 = (await h.locator('p[dir=ltr]').first().textContent()).trim();
  const F = await joinAs(b, code2, 'Farah');
  await h.getByText('1 athlete joined').waitFor({ timeout: 5000 });
  await h.getByRole('button', { name: 'Start class' }).click();
  await F.waitForURL('**/summary', { timeout: 30000 });
  await F.goto(BASE + '/community?tab=all');
  const pinned = F.getByRole('list', { name: 'Your rank' });
  await pinned.waitFor();
  const pinText = (await pinned.textContent()).replace(/\s+/g, ' ');
  const top = await F.getByRole('list', { name: 'All time' }).locator('li').count();
  log('own row pinned below the top', top, ':', pinText.trim());
  assert(top === 10 && /Farah/.test(pinText) && /You/.test(pinText), 'pinned own row');
  // The goal rotates weekly (sessions / minutes / XP): Farah's one 16 s run counts as 1 session, 0 minutes or her XP.
  const goalText = await F.getByText(/Finish 3 sessions this week|Move for 120 minutes this week|Earn 2,500 XP this week/).textContent();
  const want = /sessions/.test(goalText) ? '1' : /minutes/.test(goalText) ? '0' : (pinText.match(/(\d+) XP/) || [])[1];
  const got = await F.getByRole('progressbar', { name: 'Your progress' }).getAttribute('aria-valuenow');
  assert(got === want, `my challenge progress (${goalText.trim()}) = ${want}, got ${got}`);
  await F.screenshot({ path: SHOTS + 'community-pinned.png', fullPage: true });

  // ── History ──
  const hist = (await F.getByRole('heading', { name: 'Your history' }).locator('..').locator('li').allTextContents()).map(s => s.replace(/\s+/g, ' '));
  log('history:', hist);
  assert(hist.length === 1 && /Board test/.test(hist[0]) && /\+47/.test(hist[0]), 'history row: 16 s × 1.3 = 21 + block 50 capped at 16 credited s + streak 10');

  // ── Friends with consent ──
  await P.Ana.goto(BASE + '/community?tab=friends');
  const anaCode = (await P.Ana.getByTestId('friend-code').textContent()).trim();
  await P.Bilal.goto(BASE + '/community?tab=friends');
  await P.Bilal.getByLabel("Friend's code").fill(anaCode.toLowerCase());
  await P.Bilal.getByRole('button', { name: 'Add friend' }).click();
  await P.Bilal.getByText("Request sent. You'll be friends once they accept.").waitFor();
  assert(!(await (P.Bilal.getByRole('list', { name: 'Friends', exact: true })).textContent()).includes('Ana'), 'pending request ≠ friend on the board');
  await P.Ana.reload();
  await P.Ana.getByText('Wants to be friends').first().waitFor();
  await P.Ana.getByRole('button', { name: 'Accept' }).click();
  await P.Bilal.waitForFunction(() => [...document.querySelectorAll('ol[aria-label="Friends"] li')].some(li => li.textContent.includes('Ana')), null, { timeout: 8000 });
  log('friend request needed consent; after Accept, Bilal\'s Friends board shows Ana live');
  await P.Bilal.getByLabel("Friend's code").fill(anaCode);
  await P.Bilal.getByRole('button', { name: 'Add friend' }).click();
  await P.Bilal.getByText("You're already friends.").waitFor();
  await P.Bilal.getByLabel("Friend's code").fill('0000-0000');
  await P.Bilal.getByRole('button', { name: 'Add friend' }).click();
  await P.Bilal.getByText('No one has that code. Check it and try again.').waitFor();
  log('already-friends and unknown-code messages');

  // ── Privacy: Chen goes private → disappears from the public board live ──
  assert(await has(w, 'Chen'), 'Chen on the board before');
  await P.Chen.goto(BASE + '/me');
  await P.Chen.getByText('Private', { exact: true }).click();
  await P.Chen.getByRole('button', { name: 'Save' }).click();
  await w.waitForFunction(() => ![...document.querySelectorAll('ol li')].some(li => li.textContent.includes('Chen')), null, { timeout: 8000 });
  await P.Chen.goto(BASE + '/community');
  await P.Chen.getByText("Your profile is private, so you're not on public leaderboards.").waitFor();
  log('Chen set Private → gone from the watcher\'s board live, and sees why on their own page');
  // Leave-leaderboard toggle
  await P.Dana.goto(BASE + '/me');
  await P.Dana.getByLabel('Appear on leaderboards').uncheck();
  await P.Dana.getByRole('button', { name: 'Save' }).click();
  await w.waitForFunction(() => ![...document.querySelectorAll('ol li')].some(li => li.textContent.includes('Dana')), null, { timeout: 8000 });
  log('Dana left the leaderboards → removed live');

  // ── Tab switch (the watcher started on All time) + no sensitive fields anywhere ──
  await w.waitForTimeout(2000); // let the live-update highlights finish first
  await w.getByRole('link', { name: 'This week' }).click();
  await w.waitForURL('**tab=week');
  await w.waitForTimeout(300);
  assert(await w.locator('.fq-flash').count() === 0, 'tab switch: no highlight on unchanged rows');
  const weekRows = await boardNames(w);
  log('This week tab:', weekRows.length, 'rows | #1', weekRows[0]);
  const html = await w.content();
  assert(!/heart|weight|bpm|kg\b|body fat/i.test(html), 'no health/body fields');

  // ── Arabic community at 375 ──
  await w.getByRole('button', { name: 'Switch to Arabic' }).click();
  await w.waitForFunction(() => document.documentElement.dir === 'rtl');
  await w.getByRole('heading', { name: 'المجتمع' }).waitFor();
  const clipped = await w.evaluate(() => [...document.querySelectorAll('h1,h2,p,button,a,span')]
    .filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible' && !e.className.includes('truncate') && !e.className.includes('sr-only')).map(e => e.textContent.slice(0, 30)));
  log('Arabic community 375: overflow', await overflow(w), '| clipped', JSON.stringify(clipped));
  assert(await overflow(w) === 0 && clipped.length === 0, 'arabic layout');
  await w.waitForTimeout(2000); // let any row highlight finish before the screenshot
  assert(await w.locator('.fq-flash').count() === 0, 'switching tab must not highlight unchanged rows');
  await w.screenshot({ path: SHOTS + 'community-ar.png', fullPage: true });
  await P.Bilal.getByRole('button', { name: 'Switch to Arabic' }).click();
  await P.Bilal.waitForFunction(() => document.documentElement.dir === 'rtl');
  assert(await overflow(P.Bilal) === 0, 'arabic friends tab');
  await P.Bilal.screenshot({ path: SHOTS + 'friends-ar.png', fullPage: true });

  console.log(errors.length ? 'console errors/warnings:\n' + errors.join('\n') : 'console errors/warnings: none');
  await b.close();
  if (errors.length) process.exit(1);
})().catch(e => { console.error('E2E FAILED', e.message); console.error(errors); process.exit(1); });
