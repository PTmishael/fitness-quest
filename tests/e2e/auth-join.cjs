// Browser test (Playwright). Run against a fresh server in Demo mode: npm run build && npm start, then npm run e2e.
const { chromium, devices } = require('playwright');
const SHOTS = (process.env.SHOTS_DIR || require('os').tmpdir()) + '/';
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const errors = [];
const watch = (p, tag) => {
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`[${tag}] ${m.type()}: ${m.text()}`); });
  p.on('pageerror', e => errors.push(`[${tag}] pageerror: ${e.message}`));
};
const overflow = p => p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
(async () => {
  const b = await chromium.launch();
  // Window A: coach
  const ca = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const coach = await ca.newPage(); watch(coach, 'coach');
  await coach.goto(BASE + '/sign-in?next=/coach');
  await coach.getByRole('button', { name: 'Continue as demo coach' }).click();
  await coach.waitForURL('**/coach');
  console.log('coach dashboard:', await coach.locator('h2').first().textContent());
  await coach.screenshot({ path: SHOTS + 'coach.png' });

  // Window B: guest athlete on a 375px phone
  const pa = await b.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
  const ath = await pa.newPage(); watch(ath, 'athlete');
  await ath.goto(BASE + '/join');
  console.log('join overflow px:', await overflow(ath));
  for (const d of '246810') await ath.getByRole('button', { name: 'Digit ' + d }).click();
  await ath.getByLabel('Display name').waitFor();
  await ath.screenshot({ path: SHOTS + 'join-name.png' });
  await ath.getByLabel('Display name').fill('Test Runner');
  await ath.getByRole('button', { name: 'Join class' }).click();
  await ath.waitForURL('**/ready**');
  console.log('ready overflow px:', await overflow(ath));
  await ath.screenshot({ path: SHOTS + 'ready.png', fullPage: true });
  await ath.getByRole('button', { name: "I'm ready" }).click();
  await ath.waitForURL('**/play/**');
  console.log('lobby:', (await ath.getByRole('status').textContent()), '|', await ath.locator('h1').first().textContent());
  await ath.screenshot({ path: SHOTS + 'lobby.png' });

  // Wrong code path
  const wrong = await pa.newPage(); watch(wrong, 'wrong');
  await wrong.goto(BASE + '/join?code=111111');
  await wrong.getByText("We couldn't find").waitFor();
  console.log('wrong code message shown');
  await wrong.close();

  // Arabic toggle on the phone
  await ath.goto(BASE + '/join');
  await ath.getByRole('button', { name: 'Switch to Arabic' }).click();
  await ath.waitForFunction(() => document.documentElement.dir === 'rtl');
  console.log('dir:', await ath.evaluate(() => document.documentElement.dir), 'lang:', await ath.evaluate(() => document.documentElement.lang), 'overflow:', await overflow(ath));
  await ath.screenshot({ path: SHOTS + 'join-ar.png' });
  for (const path of ['/', '/me', '/ready?next=/']) {
    await ath.goto(BASE + path);
    console.log('ar', path, 'overflow:', await overflow(ath));
  }
  await ath.goto(BASE + '/me'); await ath.screenshot({ path: SHOTS + 'me-ar.png', fullPage: true });
  await ath.goto(BASE + '/'); await ath.screenshot({ path: SHOTS + 'home-ar.png' });
  // Clipped text check: any element whose text overflows its box horizontally
  const clipped = await ath.evaluate(() => [...document.querySelectorAll('h1,h2,p,button,a,label,span')].filter(e => !e.matches('[class*=sr-only]') && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible').map(e => e.textContent.slice(0, 30)));
  console.log('clipped:', clipped);

  // Profile save in Arabic
  await ath.goto(BASE + '/me');
  await ath.getByLabel('الاسم الحقيقي (اختياري)').fill('Test R.');
  await ath.getByRole('button', { name: 'حفظ' }).click();
  await ath.getByText('تم الحفظ').waitFor();
  console.log('profile saved');

  // Coach still sees English; home in EN at 375
  const hp = await pa.newPage(); watch(hp, 'home');
  console.log('coach lang:', await coach.evaluate(() => document.documentElement.lang));
  await b.close();
  console.log('console errors/warnings:', errors.length ? errors : 'none');
})().catch(e => { console.error('E2E FAILED', e.message); console.log(errors); process.exit(1); });
