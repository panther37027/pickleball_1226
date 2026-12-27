/** On phones and tablets: see the projects in playwright.config.ts. */
import { type Locator, type Page, expect, test } from '@playwright/test';

test.beforeEach(({ page }) => {
  page.on('pageerror', (err) => {
    throw err;
  });
});

const tap = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).tap();
const screenIs = (page: Page, screen: string | null) =>
  page.waitForFunction((s) => window.__pickleball?.screen() === s, screen);
const state = (page: Page) => page.evaluate(() => window.__pickleball!.state());
const place = (page: Page, id: number) =>
  page.evaluate((i) => window.__pickleball!.positions()[i]!, id);

/** The title screen, skipping Safari's advice about the Home Screen. */
async function openTitle(page: Page) {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.ready);
  if ((await page.evaluate(() => window.__pickleball!.screen())) === 'homescreen')
    await tap(page, 'Skip');
  await screenIs(page, 'title');
}
async function openSetup(page: Page) {
  await openTitle(page);
  await page.waitForFunction(() => window.__pickleball!.assets().state !== 'loading');
  await tap(page, 'Play');
  await screenIs(page, 'setup');
}
async function play(page: Page) {
  await tap(page, 'Start match');
  await screenIs(page, 'ready');
  await tap(page, "Let's play");
  await page.waitForFunction(() => !window.__pickleball!.paused());
}

/** A thumb on the stick, pushed (dx, dy) pixels from where it lands. Lifted with `lift`. */
const push = (page: Page, dx: number, dy: number) =>
  page.locator('.stick-zone').evaluate(
    (zone, [x, y]) => {
      const at = { x: innerWidth * 0.2, y: innerHeight * 0.65 };
      const send = (type: string, clientX: number, clientY: number) =>
        zone.dispatchEvent(
          new PointerEvent(type, { pointerId: 77, clientX, clientY, bubbles: true }),
        );
      send('pointerdown', at.x, at.y);
      send('pointermove', at.x + x!, at.y + y!);
    },
    [dx, dy],
  );
const lift = (page: Page) =>
  page
    .locator('.stick-zone')
    .evaluate((zone) => zone.dispatchEvent(new PointerEvent('pointerup', { pointerId: 77 })));

test('E2E-38 doubles by touch: the stick moves you, and a shot button serves while you steer', async ({
  page,
}) => {
  await openSetup(page);
  await play(page);
  await expect(page.locator('#prompt')).toHaveText('Your serve: line up, then tap a shot');
  const from = await place(page, 0);
  await push(page, -60, 0);
  await expect(page.locator('#touch .stick')).toBeVisible();
  await page.waitForFunction((x) => window.__pickleball!.positions()[0]!.x < x - 0.3, from.x);
  await tap(page, 'Drive'); // with the other thumb still down
  await page.waitForFunction(() => window.__pickleball!.shots() > 0);
  await lift(page);
  await expect(page.locator('#touch .stick')).toBeHidden();
  expect((await state(page)).players).toBe(4);
  // One person: one ring.
  expect(
    await page.evaluate(() => window.__pickleball!.rings().filter((r) => r !== null).length),
  ).toBe(1);
});

test('E2E-39 singles by touch; only one position can be you, and picking another changes places', async ({
  page,
}) => {
  await openSetup(page);
  const who = page.locator('.slot .field select');
  await expect(who.nth(0).locator('option')).toHaveText([
    'You',
    'CPU · Easy',
    'CPU · Medium',
    'CPU · Hard',
  ]);
  await who.nth(3).selectOption('touch');
  await expect(who.nth(0)).toHaveValue('cpu-medium');
  await expect(who.nth(3)).toHaveValue('touch');
  await page.getByRole('radio', { name: /Singles/ }).tap();
  await expect(who).toHaveCount(2);
  await expect(who.nth(1)).toHaveValue('touch'); // still on the blue team
  await play(page);
  expect((await state(page)).players).toBe(2);
  expect(await page.evaluate(() => window.__pickleball!.rings().map((r) => r !== null))).toEqual([
    false,
    true,
  ]);
  // The far end is yours, and so is the camera: up the screen is still toward the net.
  await page.waitForFunction(() => window.__pickleball!.state().phase === 'inPlay');
});

test('E2E-40 turned upright, the match pauses and asks to be turned back', async ({ page }) => {
  await openSetup(page);
  await play(page);
  const { width, height } = page.viewportSize()!;
  await expect(page.locator('#rotate')).toBeHidden();
  await page.setViewportSize({ width: height, height: width });
  await expect(page.locator('#rotate')).toBeVisible();
  await page.waitForFunction(() => window.__pickleball!.paused());
  await page.setViewportSize({ width, height });
  await expect(page.locator('#rotate')).toBeHidden();
  await screenIs(page, 'pause');
  await tap(page, 'Resume');
  await page.waitForFunction(() => !window.__pickleball!.paused());
});

test('E2E-41 going to another app pauses the match and lets go of the stick', async ({ page }) => {
  await openSetup(page);
  await play(page);
  await push(page, 60, 0);
  const hide = (hidden: boolean) =>
    page.evaluate((on) => {
      Object.defineProperty(document, 'hidden', { value: on, configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    }, hidden);
  await hide(true);
  await hide(false);
  await screenIs(page, 'pause');
  await expect(page.locator('#touch')).toBeHidden();
  await tap(page, 'Resume');
  await expect(page.locator('#touch')).toBeVisible();
  await expect(page.locator('#touch .stick')).toBeHidden();
});

test('E2E-42 everything fits: buttons in reach on every screen, nothing on top of anything', async ({
  page,
}) => {
  const { width, height } = page.viewportSize()!;
  /** On screen, and big enough for a finger. */
  const inReach = async (l: Locator) => {
    const b = (await l.boundingBox())!;
    expect(b.x, String(l)).toBeGreaterThanOrEqual(0);
    expect(b.y, String(l)).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width, String(l)).toBeLessThanOrEqual(width);
    expect(b.y + b.height, String(l)).toBeLessThanOrEqual(height);
    expect(Math.min(b.width, b.height), String(l)).toBeGreaterThanOrEqual(40);
    return b;
  };
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  await openTitle(page);
  await page.waitForFunction(() => window.__pickleball!.assets().state !== 'loading');
  for (const name of ['Play', 'How to play', 'Options', 'Credits']) await inReach(button(name));
  for (const name of ['How to play', 'Options', 'Credits']) {
    await tap(page, name);
    await inReach(button('Done'));
    // It scrolls up and down, never sideways.
    const sideways = await page.locator('#menus').evaluate((m) => m.scrollWidth - m.clientWidth);
    expect(sideways, name).toBeLessThanOrEqual(0);
    await tap(page, 'Done');
  }
  await tap(page, 'Play');
  await inReach(button('Start match'));
  await play(page);

  const parts = {
    pause: page.locator('#play'),
    camera: page.locator('#camera'),
    dink: button('Dink'),
    drive: button('Drive'),
    lob: button('Lob'),
  };
  const boxes: [string, { x: number; y: number; width: number; height: number }][] = [];
  for (const [name, l] of Object.entries(parts)) boxes.push([name, await inReach(l)]);
  boxes.push(['prompt', (await page.locator('#prompt').boundingBox())!]);
  boxes.push(['score', (await page.locator('#hud').boundingBox())!]);
  for (const [i, [a, p]] of boxes.entries())
    for (const [b, q] of boxes.slice(i + 1)) {
      // The shot buttons are round, so measure between their middles.
      const round = [a, b].every((n) => ['dink', 'drive', 'lob'].includes(n));
      const [dx, dy] = [
        Math.abs(p.x + p.width / 2 - q.x - q.width / 2),
        Math.abs(p.y + p.height / 2 - q.y - q.height / 2),
      ];
      const apart = round
        ? Math.hypot(dx, dy) >= (p.width + q.width) / 2
        : dx >= (p.width + q.width) / 2 || dy >= (p.height + q.height) / 2;
      expect(apart, `${a} and ${b}`).toBe(true);
    }
  await page.locator('#play').tap();
  await screenIs(page, 'pause');
  for (const name of ['Resume', 'Restart match', 'Options', 'How to play', 'Quit to title'])
    await inReach(button(name));
});

test('E2E-43 a match by touch goes all the way to the results, and a rematch', async ({ page }) => {
  await openSetup(page);
  await page.getByRole('radio', { name: /Singles/ }).tap();
  await play(page);
  await page.locator('#play').tap();
  await page.getByLabel('End the match after the next point').check();
  await tap(page, 'Resume');
  await page.evaluate(() => {
    // Serve and swing whenever there's something to press.
    window.setInterval(() => {
      document
        .querySelector('.shot.drive')
        ?.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 5, bubbles: true }));
    }, 150);
    window.__pickleball!.speed(6);
  });
  await screenIs(page, 'results');
  await expect(page.locator('#touch')).toBeHidden();
  await expect(page.getByText(/You (win|lose)/)).toBeVisible();
  await tap(page, 'Rematch');
  await screenIs(page, 'ready');
});

test('E2E-45 real fingers, two at once: one steers while the other hits', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'only Chrome lets a test use two fingers');
  await openSetup(page);
  await play(page);
  const from = await place(page, 0);
  const cdp = await page.context().newCDPSession(page);
  const { width, height } = page.viewportSize()!;
  const thumb = { x: width * 0.2, y: height * 0.6, id: 1 };
  const b = (await page.getByRole('button', { name: 'Lob', exact: true }).boundingBox())!;
  const other = { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 2 };
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    touchPoints: { x: number; y: number; id: number }[],
  ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await touch('touchStart', [thumb]);
  const pushed = { ...thumb, x: thumb.x - 55 };
  await touch('touchMove', [pushed]);
  await page.waitForFunction((x) => window.__pickleball!.positions()[0]!.x < x - 0.2, from.x);
  await touch('touchStart', [pushed, other]);
  await page.waitForFunction(() => window.__pickleball!.shots() > 0);
  await expect(page.locator('#touch .stick')).toBeVisible(); // still steering
  await touch('touchEnd', []);
  await expect(page.locator('#touch .stick')).toBeHidden();
});

test('E2E-46 Safari offers the Home Screen steps at each visit, until told not to; Chrome never does', async ({
  page,
  browserName,
}) => {
  const screen = () => page.evaluate(() => window.__pickleball!.screen());
  const visit = async () => {
    await page.goto('./?location=gym');
    await page.waitForFunction(() => window.__pickleball?.ready);
  };
  await visit();
  const again = page.getByRole('button', { name: 'Add to Home Screen' });
  if (browserName !== 'webkit') {
    expect(await screen()).toBe('title');
    await expect(again).toHaveCount(0);
    return;
  }
  expect(await screen()).toBe('homescreen');
  await expect(page.locator('.steps li')).toHaveCount(4);
  const { height } = page.viewportSize()!;
  for (const name of ['Skip', 'Don’t show again']) {
    const b = (await page.getByRole('button', { name }).boundingBox())!;
    expect(b.y + b.height, name).toBeLessThanOrEqual(height);
  }
  await tap(page, 'Skip');
  expect(await screen()).toBe('title');
  await visit();
  expect(await screen()).toBe('homescreen');
  await tap(page, 'Don’t show again');
  expect(await screen()).toBe('title');
  await visit();
  expect(await screen()).toBe('title');
  // Still there for anyone who changes their mind.
  await again.tap();
  expect(await screen()).toBe('homescreen');
});

test('E2E-47 opened from the Home Screen, the game says nothing about it', async ({ page }) => {
  await page.addInitScript(() =>
    Object.defineProperty(navigator, 'standalone', { value: true, configurable: true }),
  );
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.ready);
  expect(await page.evaluate(() => window.__pickleball!.screen())).toBe('title');
  await expect(page.getByRole('button', { name: 'Add to Home Screen' })).toHaveCount(0);
});

test('E2E-48 the frame rate is switched on and off from the pause menu', async ({ page }) => {
  await openSetup(page);
  await play(page);
  await page.locator('#play').tap();
  await page.getByLabel('Show frame rate').check();
  await tap(page, 'Resume');
  await page.waitForFunction(() => /\d+ fps/.test(window.__pickleball!.perf().text));
  await page.locator('#play').tap();
  await page.getByLabel('Show frame rate').uncheck();
  expect((await page.evaluate(() => window.__pickleball!.perf())).visible).toBe(false);
});

test('E2E-52 How to play explains touch, not keys, in sections that open with a tap', async ({
  page,
}) => {
  await openTitle(page);
  await tap(page, 'How to play');
  const titles = page.locator('.help summary');
  await expect(titles).toHaveText([
    'Touch controls',
    'Shots',
    'Serving and receiving',
    'Rules to know',
  ]);
  await expect(page.locator('.help details[open]')).toHaveCount(0);
  await expect(page.getByText(/Left thumb/)).toBeHidden();
  await titles.first().tap();
  await expect(page.getByText(/Left thumb/)).toBeVisible();
  await expect(page.locator('.help')).not.toContainText(/press|Player 2|Xbox/);
});
