// Browser test: exercise library in the builder, photos in the player, class reactions + chat (D-76, D-77).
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
const shots = process.env.SHOTS;

async function joinAs(browser, code, name) {
  const ctx = await browser.newContext({ viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true });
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
  const h = await (await b.newContext({ viewport: { width: 1280, height: 900 } })).newPage(); watch(h, 'host');
  await h.goto(BASE + '/sign-in?next=/coach');
  await h.getByRole('button', { name: 'Continue as demo coach' }).click();
  await h.waitForURL('**/coach');

  // ── Library: build a workout from it ──
  await h.getByRole('button', { name: 'New blank workout' }).click();
  await h.waitForURL('**/coach/workouts/**');
  await h.getByLabel('Workout title').fill('Library test');
  await h.getByRole('button', { name: '+ Library' }).first().click();
  const dlg = h.getByRole('dialog');
  await dlg.getByText(/\d+ exercises/).waitFor();
  await dlg.getByRole('searchbox').or(dlg.getByLabel('Search exercises')).first().fill('plank');
  await dlg.getByRole('button', { name: /^Plank/ }).first().click();
  const photos = dlg.locator('img[src*="free-exercise-db"]');
  await photos.first().waitFor();
  assert(await photos.count() === 2, 'detail shows 2 photos');
  if (shots) await h.screenshot({ path: `${shots}/library-detail.png` });
  await dlg.getByRole('button', { name: 'Use this exercise' }).click();
  await h.getByText('Plank', { exact: true }).first().waitFor();
  log('picked Plank from the library');

  // Swap it for another exercise; timing stays
  await h.getByRole('button', { name: /Plank — Edit details/ }).click();
  await h.getByRole('spinbutton', { name: 'Duration (s)' }).fill('14');
  await h.getByRole('button', { name: 'Change exercise' }).click();
  await dlg.getByLabel('Search exercises').fill('goblet squat');
  await dlg.getByRole('button', { name: /^Goblet Squat/ }).first().click();
  await dlg.getByRole('button', { name: 'Use this exercise' }).click();
  assert(await h.getByLabel('Exercise name').inputValue() === 'Goblet Squat', 'swapped name');
  assert(await h.getByRole('spinbutton', { name: 'Duration (s)' }).inputValue() === '14', 'kept duration');
  log('swapped to Goblet Squat, duration kept at 14 s');

  // Unless it's from YouTube: a custom exercise with a video link
  await h.getByRole('button', { name: '+ Custom' }).click();
  await h.getByRole('button', { name: /New exercise — Edit details/ }).click();
  await h.getByLabel('Exercise name').nth(1).fill('Coach demo');
  await h.getByLabel(/Video or picture link/).nth(1).fill('https://youtu.be/dQw4w9WgXcQ');
  await h.getByRole('spinbutton', { name: 'Duration (s)' }).nth(1).fill('10');
  await h.locator('img[src*="i.ytimg.com"]').first().waitFor();
  log('YouTube link shows its thumbnail in the builder');
  if (shots) await h.screenshot({ path: `${shots}/builder.png`, fullPage: true });
  await h.getByRole('button', { name: 'Publish' }).click();
  await h.getByRole('button', { name: 'Open class' }).click();
  await h.waitForURL('**/coach/class/**');
  const code = (await h.locator('p[dir=ltr]').first().textContent()).trim();

  // ── Reactions + chat ──
  const a = await joinAs(b, code, 'Ana');
  const z = await joinAs(b, code, 'Zed');
  await a.getByRole('button', { name: 'Send 😢' }).waitFor();
  log('athletes see reactions in the lobby');
  await h.getByRole('button', { name: 'Start class' }).click();
  await h.getByRole('timer').waitFor();
  await a.getByRole('timer').waitFor();
  assert(await a.locator('img[src*="free-exercise-db"]').count() >= 1, 'player shows library photo');
  log('player shows the exercise photo');

  await a.getByRole('button', { name: 'Send 😢' }).click();
  await z.locator('.fq-float', { hasText: '😢' }).waitFor({ timeout: 4000 });
  await h.locator('.fq-float', { hasText: '😢' }).waitFor({ timeout: 4000 });
  log('reaction floats up on other athletes and the coach');

  await a.getByRole('button', { name: 'Open chat' }).click();
  await a.getByLabel('Cheer someone on…').fill('Let’s go team!');
  await a.getByRole('button', { name: 'Send', exact: true }).click();
  await a.getByText('Let’s go team!').waitFor();
  await z.getByText('1 new').waitFor({ timeout: 4000 });
  log('text message → unread badge on others');
  if (shots) await a.screenshot({ path: `${shots}/chat-athlete.png` });

  // Rate limit is visible, not silent
  await a.getByLabel('Cheer someone on…').fill('again');
  await a.getByRole('button', { name: 'Send', exact: true }).click();
  await a.getByText('One moment — then send again.').waitFor();
  log('sending twice within 2 s shows a gentle "one moment"');

  // Coach: mute Ana, then chat off
  await h.getByRole('button', { name: 'Open chat' }).click();
  await h.getByRole('button', { name: 'Mute Ana' }).click();
  await h.getByRole('button', { name: 'Unmute Ana' }).waitFor();
  await a.waitForTimeout(400);
  await a.getByRole('button', { name: 'Close chat' }).click();
  await a.getByRole('button', { name: 'Open chat' }).click();
  await a.getByText('The coach paused your chat for this class.').waitFor({ timeout: 16000 });
  log('coach muted Ana: her text box is replaced by a note');
  await h.getByLabel(/Chat on/).click();
  await h.waitForFunction(() => !document.querySelector('dialog input[type=checkbox]')?.checked);
  await z.getByRole('button', { name: 'Open chat' }).click();
  await z.getByText('The coach turned chat off. Reactions still work.').waitFor({ timeout: 16000 });
  await z.getByRole('button', { name: 'Close chat' }).click();
  await z.getByRole('button', { name: 'Send 👏' }).click();
  await h.locator('.fq-float', { hasText: '👏' }).waitFor({ timeout: 4000 });
  log('chat off: text closed, reactions still work');
  await h.getByRole('button', { name: 'Close chat' }).click();

  assert(await overflow(a) <= 0 && await overflow(z) <= 0, 'no horizontal scroll at 375 px');

  // Arabic RTL at 375
  await z.evaluate(() => { document.cookie = 'fq_locale=ar; path=/'; });
  await z.reload();
  await z.getByRole('timer').waitFor();
  assert(await z.evaluate(() => document.documentElement.dir) === 'rtl', 'rtl');
  assert(await overflow(z) <= 0, 'no horizontal scroll in Arabic');
  const clipped = await z.evaluate(() => [...document.querySelectorAll('footer button')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.textContent));
  assert(!clipped.length, 'no clipped buttons in Arabic: ' + clipped.join(','));
  if (shots) await z.screenshot({ path: `${shots}/player-ar.png` });
  log('Arabic: RTL, no sideways scroll, no clipped buttons');

  // End asks once; tapping elsewhere keeps the class going (D-98)
  await h.getByRole('button', { name: 'End class' }).click();
  await h.getByRole('dialog').waitFor();
  await h.mouse.click(20, 200);
  await h.getByRole('dialog').waitFor({ state: 'detached' });
  assert(await h.getByRole('button', { name: 'Pause' }).isVisible(), 'tap outside: still live');
  // …and after "Yes, end" the coach can still come back
  await h.getByRole('button', { name: 'End class' }).click(); await h.getByRole('button', { name: 'Yes, end' }).click();
  await h.getByText(/Class ends in \d+/).waitFor();
  await h.getByRole('button', { name: 'Back to class' }).click();
  await h.getByRole('button', { name: 'Pause' }).waitFor({ timeout: 5000 });
  log('End: tap outside cancels; "Back to class" resumes');

  // Class end clears chat
  await h.getByRole('button', { name: 'End class' }).click(); await h.getByRole('button', { name: 'Yes, end' }).click(); await h.getByRole('button', { name: 'End now' }).click();
  await h.getByText('Class finished.').first().waitFor();
  log('class ended');

  await b.close();
  const real = errors.filter(e => !/Download the React DevTools|favicon|ERR_TUNNEL_CONNECTION_FAILED/.test(e) /* the test container can't reach i.ytimg.com */);
  if (real.length) { console.log(real.join('\n')); process.exit(1); }
  console.log('media + chat: all checks passed, no console errors');
})().catch(e => { console.error(e); console.log(errors.join('\n')); process.exit(1); });
