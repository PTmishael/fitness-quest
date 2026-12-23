// Browser test (Playwright) for the level map (D-80). Run against a fresh Demo-mode server.
// Builds a 3-block class: "Warm" 6 s | "Arena" 8 s | "Finale" 30 s, then ends early in level 3.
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
  await h.getByLabel('Workout title').fill('Level test');
  const names = [['Warm', 'Jog', '6'], ['Arena', 'Squats', '8'], ['Finale', 'Plank', '30']];
  for (let i = 0; i < names.length; i++) {
    if (i > 0) await h.getByRole('button', { name: /Add block/ }).click();
    await h.getByLabel('Block name').nth(i).fill(names[i][0]);
    if (await h.getByRole('button', { name: /New exercise — Edit details/ }).count() === 0) await h.getByRole('button', { name: '+ Custom exercise' }).nth(i).click();
    await h.getByRole('button', { name: /New exercise — Edit details/ }).first().click();
    await h.getByLabel('Exercise name').nth(i).fill(names[i][1]);
    await h.getByRole('spinbutton', { name: 'Duration (s)' }).nth(i).fill(names[i][2]);
  }
  await h.locator('section[aria-label="Total"]').getByText('0:44 / 50:00').waitFor();
  await h.getByRole('button', { name: 'Publish' }).click();
  await h.getByRole('button', { name: 'Open class' }).click();
  await h.waitForURL('**/coach/class/**');
  const code = (await h.locator('p[dir=ltr]').first().textContent()).trim();
  log('44 s three-block class opened, code', code);

  const A = await joinAs(b, code, 'Mapper');
  // Lobby: the map previews every level, all locked, first level named.
  const lobbyMap = A.getByRole('list', { name: "Today's run" });
  await lobbyMap.waitFor();
  assert(await lobbyMap.locator('> li').count() === 3, 'three levels in the lobby map');
  assert(await lobbyMap.getByText('Locked').count() === 3, 'all locked before the start');
  await A.getByText('First level: Warm').waitFor();
  assert(await overflow(A) === 0, 'lobby fits 375 px');
  log('lobby shows the level map: 3 levels, all locked, "First level: Warm"');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'levels-lobby.png', fullPage: true });

  await h.getByText('1 athlete joined').waitFor({ timeout: 5000 });
  await h.getByRole('button', { name: 'Start class' }).click();

  // Segmented progress bar: one segment per level.
  await A.getByRole('timer').first().waitFor();
  const segs = await A.locator('[role=progressbar][aria-label="Class progress"] > div').count();
  assert(segs === 3, 'progress bar has one segment per level, got ' + segs);
  // Map sheet: level 1 is now playing.
  // Short blocks: the power-up offer is up (it hides the map row) — choose "Not now" first.
  await A.getByRole('button', { name: 'Not now' }).click();
  await A.getByRole('button', { name: /Level 1 of 3 · Warm/ }).click();
  const sheet = A.getByRole('dialog', { name: "Today's run" });
  await sheet.waitFor();
  await sheet.getByText('Now playing').waitFor();
  assert(await overflow(A) === 0, 'map sheet fits 375 px');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'levels-sheet.png' });
  await sheet.getByRole('button', { name: 'Close level map' }).click();
  await sheet.waitFor({ state: 'hidden' });
  log('map button opens the live map (level 1 "Now playing"), closes in one tap; bar has 3 segments');

  // Level 1 ends at 6 s → "Level cleared!" with 3 stars.
  // Level 2 is only 8 s, so its power-up offer is up at once too: "Not now" again (real levels last minutes).
  await A.getByRole('heading', { name: /Power-up for the next block · Finale/ }).waitFor({ timeout: 12000 });
  await A.getByRole('button', { name: 'Not now' }).click();
  await A.getByText('Level cleared!').waitFor({ timeout: 3000 });
  await A.getByRole('img', { name: '3 of 3 stars' }).first().waitFor();
  await A.getByText('Next level: Arena').waitFor();
  log('"Level cleared!" ★★★ toast with "Next level: Arena" after level 1');

  // Wait into level 3 (after 14 s), play a few seconds, end early.
  await A.getByText('Next level: Finale').waitFor({ timeout: 15000 });
  await A.waitForTimeout(2500);
  await A.getByRole('button', { name: 'End session' }).click();
  await A.waitForURL('**/summary');
  const map = A.getByRole('list', { name: "Today's run" });
  await map.waitFor();
  const items = map.locator('> li');
  assert(await items.nth(0).getByText('Cleared').count() === 1, 'level 1 cleared');
  assert(await items.nth(1).getByText('Cleared').count() === 1, 'level 2 cleared');
  const l3 = (await items.nth(2).innerText());
  assert(/Played/.test(l3) && !/Not played/.test(l3), 'level 3 in progress → played, got ' + l3);
  await A.getByText('2 of 3 levels cleared').waitFor();
  await A.getByText(/The chest waits for your next full run/).waitFor();
  await A.getByText('Arena cleared').waitFor();
  assert(await overflow(A) === 0, 'summary fits 375 px');
  log('summary: levels 1–2 cleared, level 3 played · "2 of 3 levels cleared" · chest waits');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'levels-summary.png', fullPage: true });

  // Arabic: same summary, RTL, no overflow or clipped text.
  await A.context().addCookies([{ name: 'fq_locale', value: 'ar', url: BASE }]);
  await A.reload();
  await A.waitForFunction(() => document.documentElement.dir === 'rtl');
  await A.getByRole('list', { name: 'جولة اليوم' }).waitFor();
  const clipped = await A.evaluate(() => [...document.querySelectorAll('h1,h2,p,button,a,span,li')].filter(e => !e.matches('[class*=sr-only]') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map(e => e.textContent.slice(0, 30)));
  assert(await overflow(A) === 0, 'Arabic summary fits 375 px');
  assert(clipped.length === 0, 'no clipped Arabic text: ' + clipped.join(' | '));
  log('Arabic summary: RTL, map present, no overflow, no clipped text');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'levels-summary-ar.png', fullPage: true });

  await b.close();
  const real = errors.filter(e => !/ERR_TUNNEL_CONNECTION_FAILED|raw\.githubusercontent/.test(e));
  if (real.length) { console.log('console errors:', real); process.exit(1); }
  log('no console errors');
})().catch(e => { console.error(e); console.log('console errors:', errors); process.exit(1); });
