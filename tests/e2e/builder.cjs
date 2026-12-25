// Browser test (Playwright). Run against a fresh server in Demo mode: npm run build && npm start, then npm run e2e.
const { chromium } = require('playwright');
const SHOTS = (process.env.SHOTS_DIR || require('os').tmpdir()) + '/';
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const errors = [];
const watch = (p, tag) => {
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${tag}] ${m.type()}: ${m.text()}`); });
  p.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
};
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const log = (...a) => console.log('✔', ...a);
(async () => {
  const b = await chromium.launch();
  const ca = await b.newContext({ viewport: { width: 1280, height: 900 } });
  const c = await ca.newPage(); watch(c, 'coach');
  await c.goto(BASE + '/sign-in?next=/coach');
  await c.getByRole('button', { name: 'Continue as demo coach' }).click();
  await c.waitForURL('**/coach');

  // 1. Template generator
  await c.getByRole('button', { name: 'New from 50-min template' }).click();
  await c.waitForURL('**/coach/workouts/**');
  const builderUrl = c.url();
  await c.getByText('On target', { exact: true }).waitFor();
  log('template → builder,', await c.locator('section[aria-label="Total"] p').first().textContent());

  // 2. Title edit + autosave
  await c.getByLabel('Workout title').fill('Tuesday Quest');
  await c.getByText('Unsaved changes').waitFor();
  await c.getByText('All changes saved').waitFor({ timeout: 8000 });
  log('autosave');

  // 3. Remove a main block → drift warning → auto-balance
  const arena = c.locator('section[aria-label="Arena II · Push & core"]');
  await arena.getByRole('button', { name: /^Arena II/ }).click();
  await arena.getByRole('button', { name: /Block settings/ }).click();
  await arena.getByRole('button', { name: 'Remove' }).first().click();
  await c.getByText('More than 3 minutes off target.').waitFor();
  log('drift:', await c.getByRole('status').filter({ hasText: 'target' }).first().textContent());
  await c.screenshot({ path: SHOTS + 'builder-drift.png' });
  await c.getByRole('button', { name: /Auto-balance rest to hit 50:00/ }).click();
  await c.getByText('On target', { exact: true }).waitFor();
  log('auto-balance →', await c.locator('section[aria-label="Total"] p').first().textContent(), '|', await c.locator('section[aria-label="Total"] [role=status]').last().textContent());

  // 4. Publish blocked by a missing low-impact alternative
  const burpeeBlock = c.locator('section[aria-label="Boss round"]');
  await burpeeBlock.getByRole('button', { name: /^Boss round/ }).click(); // blocks start folded (D-91)
  await burpeeBlock.getByRole('button', { name: /Phase 2 · Jump lunges/ }).click();
  await burpeeBlock.getByLabel('Low-impact alternative').fill('');
  await c.getByRole('button', { name: 'Publish' }).click();
  await c.getByText('High-impact exercises need a low-impact alternative.').first().waitFor();
  log('publish blocked:', await c.locator('[role=alert] h2').textContent());
  await burpeeBlock.getByLabel('Low-impact alternative').fill('Alternating reverse lunges');
  await c.getByRole('button', { name: 'Publish' }).click();
  await c.getByRole('button', { name: 'Open class' }).waitFor();
  log('published');

  // 5. Simulator
  await c.getByRole('button', { name: 'Preview' }).click();
  const dlg = c.getByRole('dialog', { name: 'Session preview' });
  await dlg.getByRole('button', { name: '60×' }).click();
  await dlg.getByRole('button', { name: 'Play' }).click();
  await c.waitForTimeout(1500);
  const t1 = await dlg.getByRole('timer').textContent();
  await dlg.getByRole('button', { name: 'Pause' }).click();
  log('sim playing at 60×, timer', t1, '| exercise:', await dlg.locator('h2').textContent());
  await dlg.getByRole('button', { name: 'Skip block' }).click();
  log('skip block →', await dlg.locator('p').filter({ hasText: /Work|Rest|Get ready|Cool/ }).first().textContent(), '|', await dlg.locator('h2').textContent());
  await dlg.getByRole('slider', { name: 'Session position' }).fill(String(2994000)); // 3 s before the end (balanced total 3000s)
  log('scrub near end, signal:', await dlg.locator('p span').first().textContent(), '| next:', await dlg.locator('p').last().textContent());
  await c.screenshot({ path: SHOTS + 'sim.png' });
  await c.keyboard.press('Escape');
  await dlg.waitFor({ state: 'detached' });
  log('sim closed with Esc');

  // 6. Persistence after reload
  await c.reload();
  await c.getByLabel('Workout title').waitFor();
  log('after reload title =', await c.getByLabel('Workout title').inputValue(), '| blocks =', await c.locator('main section[aria-label]').count() - 1);

  // 7. Open class → code + QR
  await c.getByRole('button', { name: 'Open class' }).click();
  await c.waitForURL('**/coach/class/**');
  const code = (await c.locator('p[dir=ltr]').first().textContent()).trim();
  log('class opened, code', code, '| QR svg present:', await c.locator('[role=img] svg').count() === 1);
  await c.screenshot({ path: SHOTS + 'host.png' });

  // 8. Athlete joins in a second window → host roster updates
  const pa = await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  const a = await pa.newPage(); watch(a, 'athlete');
  await a.goto(BASE + '/join?code=' + code);
  await a.getByLabel('Display name').fill('Builder Tester');
  await a.getByRole('button', { name: 'Join class' }).click();
  await a.waitForURL('**/ready**');
  await a.getByRole('button', { name: "I'm ready" }).click();
  await a.waitForURL('**/play/**');
  await c.getByText('Builder Tester').waitFor({ timeout: 6000 });
  log('host roster shows athlete');
  await c.getByRole('button', { name: 'Start class' }).click();
  await c.getByRole('timer').first().waitFor();
  await a.getByRole('timer').first().waitFor({ timeout: 6000 });
  log('host started → athlete player is live');

  // 9. List actions: duplicate + delete
  await c.goto(BASE + '/coach');
  const card = c.locator('li', { hasText: 'Tuesday Quest' }).first();
  await card.getByRole('button', { name: 'Duplicate' }).click();
  await c.locator('li', { hasText: 'Tuesday Quest (copy)' }).waitFor();
  // Delete (D-109): asks once; Cancel keeps it, Yes removes it.
  const copy = c.locator('li', { hasText: 'Tuesday Quest (copy)' });
  await copy.getByRole('button', { name: 'Delete' }).click();
  await copy.getByRole('button', { name: 'Cancel' }).click();
  if (await copy.count() !== 1) throw new Error('cancel keeps the workout');
  await copy.getByRole('button', { name: 'Delete' }).click();
  await copy.getByRole('button', { name: 'Yes, delete' }).click();
  await copy.waitFor({ state: 'detached' });
  log('duplicate + delete (cancel keeps it, yes removes it)');

  // 10. Blank workout + Arabic builder at 375
  const m = await (await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, storageState: await ca.storageState() })).newPage();
  watch(m, 'mobile-coach');
  await m.goto(builderUrl);
  await m.getByRole('button', { name: 'Switch to Arabic' }).click();
  await m.waitForFunction(() => document.documentElement.dir === 'rtl');
  await m.getByRole('button', { name: /إحماء|تسلسل|Neck/ }).first().click().catch(() => {});
  log('ar builder 375 overflow:', await overflow(m));
  await m.screenshot({ path: SHOTS + 'builder-ar.png' });
  await m.getByRole('button', { name: 'معاينة' }).click();
  log('ar sim overflow:', await overflow(m));
  await m.screenshot({ path: SHOTS + 'sim-ar.png' });
  await m.keyboard.press('Escape');
  await m.goto(BASE + '/coach');
  log('ar coach list overflow:', await overflow(m));
  const clipped = await m.evaluate(() => [...document.querySelectorAll('h1,h2,p,button,a,label,span')].filter(e => e.scrollWidth > e.clientWidth + 1 && !['visible'].includes(getComputedStyle(e).overflow) && !e.classList.contains('truncate')).map(e => e.textContent.slice(0, 30)));
  log('clipped (excluding intentional truncation):', clipped);
  await m.getByRole('button', { name: 'تمرين فارغ جديد' }).click();
  await m.waitForURL('**/coach/workouts/**');
  log('blank workout title:', await m.getByLabel('عنوان التمرين').inputValue());
  await b.close();
  console.log('console errors/warnings:', errors.length ? errors : 'none');
})().catch(e => { console.error('E2E FAILED', e.message.split('\n').slice(0, 6).join('\n')); console.log(errors); process.exit(1); });
