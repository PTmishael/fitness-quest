// Browser test (Playwright) for slice 4: power-ups, team-boost banner, +30 s rest,
// level ring, effort rating, coach report. Run against a fresh Demo-mode server.
// Builds a 35 s, two-block class: "Squat hold" 20 s | "Finale: Plank" 15 s.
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
const xpOf = async p => (await p.locator('section[aria-label="XP earned"] p').nth(0).textContent()).trim();

(async () => {
  const b = await chromium.launch();
  const hostCtx = await b.newContext({ viewport: { width: 1280, height: 900 } });
  await hostCtx.addInitScript(silence);
  const h = await hostCtx.newPage(); watch(h, 'host');
  await h.goto(BASE + '/sign-in?next=/coach');
  await h.getByRole('button', { name: 'Continue as demo coach' }).click();
  await h.waitForURL('**/coach');

  // ── Build: two blocks, one exercise each ──
  await h.getByRole('button', { name: 'New blank workout' }).click();
  await h.waitForURL('**/coach/workouts/**');
  await h.getByLabel('Workout title').fill('Power test');
  await h.getByRole('button', { name: /New exercise — Edit details/ }).click();
  await h.getByLabel('Exercise name').fill('Squat hold');
  await h.getByRole('spinbutton', { name: 'Duration (s)' }).fill('20');
  await h.getByRole('button', { name: /Add block/ }).click();
  await h.getByLabel('Block name').nth(1).fill('Finale');
  const steps2 = h.getByRole('button', { name: /New exercise — Edit details/ });
  if (await steps2.count() === 0) await h.getByRole('button', { name: '+ Custom' }).nth(1).click();
  await h.getByRole('button', { name: /New exercise — Edit details/ }).click();
  await h.getByLabel('Exercise name').nth(1).fill('Plank');
  await h.getByRole('spinbutton', { name: 'Duration (s)' }).nth(1).fill('15');
  await h.locator('section[aria-label="Total"]').getByText('0:35 / 50:00').waitFor();
  await h.getByRole('button', { name: 'Publish' }).click();
  await h.getByRole('button', { name: 'Open class' }).click();
  await h.waitForURL('**/coach/class/**');
  const classUrl = h.url();
  const code = (await h.locator('p[dir=ltr]').first().textContent()).trim();
  log('35 s two-block class opened, code', code);

  const A = await joinAs(b, code, 'Doubler');
  const B = await joinAs(b, code, 'Booster');
  const C = await joinAs(b, code, 'Rester');
  const D = await joinAs(b, code, 'Leaver');
  await h.getByText('4 athletes joined').waitFor({ timeout: 5000 });
  await h.getByRole('button', { name: 'Start class' }).click();

  // Block 1 is 20 s long, so the offer (last 30 s of a block) shows straight away.
  for (const p of [A, B, C, D]) await p.getByRole('heading', { name: /Power-up for the next block/ }).waitFor({ timeout: 5000 });
  log('power-up offer shown to every athlete in the last 30 s of block 1 (host gets none):', await h.getByRole('heading', { name: /Power-up for the next block/ }).count() === 0);
  assert(await overflow(A) === 0, 'offer fits 375 px');
  const gap = await A.evaluate(() => document.querySelector('footer').getBoundingClientRect().top - document.querySelector('#pu-title').closest('section').getBoundingClientRect().bottom);
  log('offer sits fully above the controls at 375×812 (gap', Math.round(gap), 'px)');
  assert(gap >= 0, 'offer must not hide behind the footer');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'powerup-offer.png' });

  await A.getByRole('button', { name: /Double XP/ }).click();
  await A.getByText(/Double XP: Finale/).waitFor();
  assert(await A.getByRole('heading', { name: /Power-up for the next block/ }).count() === 0, 'offer closes after a pick (one per session)');
  log('Doubler picked Double XP → chip "Double XP: Finale", offer gone');

  await B.getByRole('button', { name: /Team boost/ }).click();
  await A.getByText(/Team boost! Someone powered up the class/).waitFor({ timeout: 3000 });
  await h.getByText(/Team boost! Someone powered up the class/).waitFor({ timeout: 3000 });
  log('Booster picked Team boost → banner on other athletes and the coach screen');

  await C.getByRole('button', { name: /\+30 s rest/ }).click();
  await C.getByText(/\+30 s rest: Finale/).waitFor();
  await D.getByRole('button', { name: 'Not now' }).click();
  assert(await D.getByRole('heading', { name: /Power-up for the next block/ }).count() === 0, 'Not now hides it');
  // Leaver ends early, inside block 1 → drop-off point
  await D.waitForTimeout(1500);
  await D.getByRole('button', { name: 'End session' }).click(); await D.getByRole('button', { name: 'Yes, end' }).click();
  await D.waitForURL('**/summary');
  log('Leaver dismissed the offer and ended early');

  // Block 2 starts at 0:20 → Rester sees the bonus rest countdown instead of the exercise
  await C.getByText(/Bonus rest — back in/).waitFor({ timeout: 25000 });
  log('Rester sees "Bonus rest" during block 2:', (await C.getByText(/Bonus rest — back in/).textContent()).trim());

  // ── Summaries (natural finish at 0:35) ──
  for (const p of [A, B, C]) await p.waitForURL('**/summary', { timeout: 30000 });
  const [xa, xb, xc] = [await xpOf(A), await xpOf(B), await xpOf(C)];
  log('XP — Doubler', xa, '| Booster', xb, '| Rester', xc);
  // Bonuses are capped at credited work seconds (0009): 35 s of work → block bonus 35, not 100.
  assert(xa === '+111', 'Doubler: 26 + 19.5 → 46 steps + 35 blocks (capped) + 10 streak + 20 double');
  assert(xb === '+116', 'Booster: 46 + 35 + 10 + 25 team boost');
  assert(xc === '+56', 'Rester: 26 + 20 (one block, capped at 20 s) + 10 (rested step not scored)');
  assert(await A.getByText('Power-up: Double XP').count() === 1, 'summary names the power-up');

  // Level ring
  const lvl = await A.locator('section[aria-label="Level 1"]').textContent();
  assert(/889 XP to level 2/.test(lvl), 'level progress text: ' + lvl);
  await A.waitForTimeout(1200);
  const dash = await A.locator('section[aria-label="Level 1"] circle').nth(1).evaluate(e => getComputedStyle(e).strokeDashoffset);
  log('level ring: Level 1, 824 XP to level 2 | ring dashoffset after fill', dash);

  // Effort rating: one tap, saved, changeable
  await A.getByRole('radio', { name: /^4 — Hard/ }).click();
  await A.getByText('Hard · Saved').waitFor();
  await B.getByRole('radio', { name: /^5 — All out/ }).click();
  await B.getByText('All out · Saved').waitFor();
  await C.getByRole('radio', { name: /^2 — Comfortable/ }).click();
  await C.getByText('Comfortable · Saved').waitFor();
  await A.reload();
  assert(await A.getByRole('radio', { name: /^4 — Hard/ }).getAttribute('aria-checked') === 'true', 'effort persisted');
  log('effort ratings saved with one tap (4, 5, 2) and persist across reload');
  assert(await overflow(A) === 0, 'summary fits 375 px');
  await A.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'summary.png', fullPage: true });

  // ── Coach report ──
  await h.getByText('Class finished.').first().waitFor({ timeout: 10000 });
  const fin = await h.evaluate(() => [...document.querySelectorAll('h1')].filter(e => e.textContent === 'Class finished.')
    .map(e => { let n = e; const path = []; while (n && n !== document.body) { path.push(n.tagName + (n.hidden ? '[hidden]' : '') + (getComputedStyle(n).display === 'none' ? '{none}' : '')); n = n.parentElement; } return path.join('<'); }));
  // Seen once, not reproduced since: two host headings at once. Print where they sit if it recurs.
  if (fin.length > 1) console.log('DEBUG two headings:', JSON.stringify(fin));
  await h.getByRole('link', { name: 'View class report' }).click();
  await h.waitForURL('**/report');
  const stat = async label => (await h.locator('.card', { has: h.getByText(label, { exact: true }) }).first().locator('p').nth(1).textContent()).trim();
  const joined = await stat('Joined'), stayed = await stat('Stayed to the end'), effort = await stat('Avg. effort');
  log('report: joined', joined, '| stayed', stayed, '| avg completion', await stat('Avg. completion'), '| avg effort', effort);
  assert(joined === '4' && stayed === '3', 'joined/stayed');
  assert(effort === '3.7 / 5', 'avg effort (4+5+2)/3');
  const drop = (await h.locator('.card', { has: h.getByText('Drop-off point') }).locator('p').textContent()).trim();
  log('drop-off:', drop);
  assert(/1 left early/.test(drop), 'drop-off point');
  const top = await h.locator('.card', { has: h.getByText('Top scores') }).locator('li').allTextContents();
  log('top scores:', top.map(s => s.replace(/\s+/g, ' ')));
  assert(top[0].includes('Booster') && top[1].includes('Doubler') && top[2].includes('Rester'), 'ranked by XP');
  const ret = await h.locator('.card', { has: h.getByText('Who was there, block by block') }).locator('li').allTextContents();
  log('retention:', ret);
  assert(ret.length === 2 && ret[0].endsWith('4') && ret[1].endsWith('3'), 'retention 4 → 3');
  assert(await h.getByText('Hard', { exact: true }).count() === 0, 'individual effort never shown');
  await h.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'report.png', fullPage: true });

  // Coach list → recent classes → report link
  await h.goto(BASE + '/coach');
  const row = h.locator('li', { hasText: 'Power test' }).filter({ has: h.getByRole('link', { name: 'Report' }) });
  await row.first().waitFor();
  log('coach list shows the class under Recent classes with a Report link');

  // Arabic report on a phone
  const m = await (await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, storageState: await hostCtx.storageState() })).newPage();
  watch(m, 'ar-report');
  await m.goto(classUrl + '/report');
  await m.getByRole('button', { name: 'Switch to Arabic' }).click();
  await m.waitForFunction(() => document.documentElement.dir === 'rtl');
  await m.getByRole('heading', { name: 'تقرير الحصة' }).waitFor();
  const ov = await overflow(m);
  const clipped = await m.evaluate(() => [...document.querySelectorAll('h1,h2,p,button,a,td,th')]
    .filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible' && !e.closest('.overflow-x-auto') && !e.className.includes('truncate')).map(e => e.textContent.slice(0, 30)));
  log('Arabic report 375: overflow', ov, '| clipped', JSON.stringify(clipped));
  assert(ov === 0 && clipped.length === 0, 'arabic report layout');
  await m.screenshot({ path: (process.env.SHOTS_DIR || '/tmp/') + 'report-ar.png', fullPage: true });
  // Arabic summary
  await C.getByRole('button', { name: 'Switch to Arabic' }).click().catch(() => {});

  console.log(errors.length ? 'console errors/warnings:\n' + errors.join('\n') : 'console errors/warnings: none');
  await b.close();
  if (errors.length) process.exit(1);
})().catch(e => { console.error('E2E FAILED', e.message); console.error(errors); process.exit(1); });
