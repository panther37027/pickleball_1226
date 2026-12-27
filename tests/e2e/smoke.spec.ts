import { readFileSync } from 'node:fs';
import { type Page, expect, test } from '@playwright/test';
import { WAILUPE_PEOPLE } from '../../src/ui/names';

/** After Start match: close the controls screen (shown when people play), then play. */
async function letsPlay(page: Page) {
  await page.waitForFunction(() => {
    const pb = window.__pickleball!;
    return pb.screen() === 'ready' || (pb.screen() === null && !pb.paused());
  });
  if ((await page.evaluate(() => window.__pickleball!.screen())) === 'ready')
    await page.getByRole('button', { name: "Let's play" }).click();
  await page.waitForFunction(
    () => window.__pickleball!.screen() === null && !window.__pickleball!.paused(),
  );
}

/** From the title screen: Play → singles (quicker to draw) → (optional setup) → Start match → Let's play. */
async function startMatch(page: Page, setup?: (page: Page) => Promise<void>) {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForFunction(() => window.__pickleball!.screen() === 'setup');
  await page.getByRole('radio', { name: /Singles/ }).click();
  if (setup) await setup(page);
  await page.getByRole('button', { name: 'Start match' }).click();
  await letsPlay(page);
}

/** Match setup's scoring, points and games, folded away at first. */
const matchOptions = (page: Page) => page.locator('summary', { hasText: 'Match options' }).click();

/** Collects console errors, exceptions and failed downloads from a page. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('response', (res) => {
    if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`);
  });
  return errors;
}

/** Four pretend controllers in place of real Bluetooth ones, with the ids Chrome reports. */
async function plugInPads(page: Page, ids: string[]) {
  await page.addInitScript((names) => {
    const pads = names.map((id, index) => ({
      id,
      index,
      connected: true,
      mapping: 'standard',
      timestamp: 0,
      axes: [0, 0, 0, 0],
      buttons: Array.from({ length: 18 }, () => ({ pressed: false, touched: false, value: 0 })),
    }));
    const w = window as unknown as { __pads: typeof pads; __padReads: number };
    w.__pads = pads;
    w.__padReads = 0; // how many times the game has looked at them
    const getGamepads = () => (w.__padReads++, pads);
    Object.defineProperty(navigator, 'getGamepads', { value: getGamepads, configurable: true });
  }, ids);
}
/** Press or let go of a pretend controller's button. */
const padButton = (page: Page, pad: number, button: number, pressed: boolean) =>
  page.evaluate(
    ([i, b, on]) => {
      const { __pads } = window as unknown as {
        __pads: { buttons: { pressed: boolean }[] }[];
      };
      __pads[i as number]!.buttons[b as number]!.pressed = on as boolean;
    },
    [pad, button, pressed],
  );

test('E2E-01 loads with no console errors or 404s', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.ready === true);
  expect(errors).toEqual([]);
});

test('E2E-02 the title screen circles the court; menus stop rendering; a match starts it again', async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.waitForFunction(() => window.__pickleball!.assets().state !== 'loading');
  const from = await page.evaluate(() => window.__pickleball!.camera().pos);
  await page.waitForFunction((p) => {
    const c = window.__pickleball!.camera().pos;
    return Math.hypot(c.x - p.x, c.z - p.z) > 0.15;
  }, from);
  // Any other screen holds the view still, to save power.
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const idle = await page.evaluate(() => window.__pickleball!.frames());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__pickleball!.frames())).toBe(idle);
  await page.getByRole('button', { name: 'Start match' }).click();
  await letsPlay(page);
  await page.waitForFunction((n) => window.__pickleball!.frames() > n + 10, idle);

  const canvas = page.locator('#app canvas');
  const png = await canvas.screenshot();
  const distinct = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    const colours = new Set<number>();
    for (let i = 0; i < data.length; i += 4 * 37)
      colours.add((data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!);
    return colours.size;
  }, png.toString('base64'));
  expect(distinct).toBeGreaterThan(20);
});

test('E2E-03 title → setup → the default doubles match by keyboard only; B serves and the CPU plays it', async ({
  page,
}) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.keyboard.press('Enter'); // "Play" has focus
  await page.waitForFunction(() => window.__pickleball!.screen() === 'setup');
  // "Start match" has it already.
  await page.keyboard.press('Enter');
  // The controls screen: Enter again ("Let's play" has focus).
  await page.waitForFunction(() => window.__pickleball!.screen() === 'ready');
  await page.keyboard.press('Enter');
  await page.waitForFunction(
    () =>
      window.__pickleball!.state().phase === 'preServe' && window.__pickleball!.screen() === null,
  );
  expect(await page.evaluate(() => window.__pickleball!.state().players)).toBe(4);
  await expect(page.locator('#prompt')).toContainText('Your serve');
  await page.keyboard.press('KeyB');
  await page.waitForFunction(() => window.__pickleball!.state().phase !== 'preServe');
  await page.waitForFunction(
    () => window.__pickleball!.shots() >= 2 || window.__pickleball!.state().phase === 'dead',
    null,
    { timeout: 15_000 },
  );
});

test('E2E-04 Pause stops rendering and opens the pause menu; Resume restarts it', async ({
  page,
}) => {
  await startMatch(page);
  await page.waitForFunction(() => window.__pickleball!.frames() > 5);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__pickleball!.screen() === 'pause');
  const before = await page.evaluate(() => window.__pickleball!.frames());
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__pickleball!.frames())).toBe(before);
  await page.getByRole('button', { name: 'Resume' }).click();
  await page.waitForFunction((n) => window.__pickleball!.frames() > n + 5, before);
  // The on-screen button does the same, and Esc closes the menu again.
  await page.getByRole('button', { name: 'Pause' }).click();
  await page.waitForFunction(() => window.__pickleball!.screen() === 'pause');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !window.__pickleball!.paused());
});

test('E2E-05 the camera button and C key cycle chase → broadcast → overview; Restart goes back to chase', async ({
  page,
}) => {
  await startMatch(page);
  const mode = () => page.evaluate(() => window.__pickleball!.camera().mode);
  expect(await mode()).toBe('chase');
  await page.getByRole('button', { name: /camera/i }).click();
  expect(await mode()).toBe('broadcast');
  await page.waitForFunction(() => window.__pickleball!.camera().pos.x > 8);
  await page.keyboard.press('KeyC');
  expect(await mode()).toBe('overview');
  await page.keyboard.press('KeyC');
  expect(await mode()).toBe('chase');
  await page.keyboard.press('KeyC');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Restart match' }).click();
  expect(await mode()).toBe('chase');
});

test('E2E-06 two players on one keyboard: P1 vs P2 doubles with CPU partners, straight into the chase camera', async ({
  page,
}) => {
  await page.addInitScript(() =>
    localStorage.setItem('pickleball1226.settings.v1', '{"controlsPopup":false}'),
  );
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByLabel('Blue team · blue shirt').selectOption('kb2');
  // From the title's view to the match's in one go, not a glide.
  const start = page.getByRole('button', { name: 'Start match' });
  const [title, match] = await start.evaluate((button) => {
    const before = window.__pickleball!.camera();
    (button as HTMLButtonElement).click();
    return [before, window.__pickleball!.camera()] as const;
  });
  expect(title.pos.x).toBeGreaterThan(3);
  expect(match.mode).toBe('chase');
  expect(Math.abs(match.pos.x)).toBeLessThan(2.6);
  expect(match.pos.y).toBeCloseTo(4.6, 1);
  expect(await page.evaluate(() => window.__pickleball!.state().players)).toBe(4);
  await expect(page.locator('#prompt')).toContainText('P1 to serve');
  await page.waitForFunction(() => !window.__pickleball!.paused());
  await page.keyboard.press('KeyB'); // P1 serves
  await page.waitForFunction(() => window.__pickleball!.state().phase !== 'preServe');
});

test('E2E-07 the same device can not be picked twice', async ({ page }) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('radio', { name: /Singles/ }).click();
  await page.getByLabel('Blue', { exact: true }).selectOption('kb1');
  await expect(page.getByRole('alert')).toContainText('picked for 2 players');
  await expect(page.getByRole('button', { name: 'Start match' })).toBeDisabled();
});

test('E2E-08 the full match flow: a CPU-only match ends on the results screen', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.emulateMedia({ reducedMotion: 'no-preference' }); // so the ending moves
  await startMatch(page, async (p) => {
    await p.getByLabel('Red', { exact: true }).selectOption('cpu-hard');
    await p.getByLabel('Blue', { exact: true }).selectOption('cpu-easy');
    await matchOptions(p);
    await p.getByLabel('Scoring').selectOption('rally'); // half as long
  });
  await page.evaluate(() => window.__pickleball!.speed(20)); // fast-forward
  await page.waitForFunction(() => window.__pickleball!.screen() === 'results', null, {
    timeout: 140_000,
  });
  await expect(page.getByRole('heading')).toContainText('wins');
  // The winner dances, the loser is down on the ground crying, and the camera goes round.
  await page.waitForFunction(() => window.__pickleball!.finale()?.every((p) => p.settled === 1));
  const cast = (await page.evaluate(() => window.__pickleball!.finale()))!;
  expect(cast.filter((p) => p.mood === 'dance')).toHaveLength(1);
  expect(cast.find((p) => p.mood !== 'dance')!.head).toBeLessThan(1);
  const from = await page.evaluate(() => window.__pickleball!.camera().pos);
  await page.waitForFunction((p) => {
    const c = window.__pickleball!.camera().pos;
    return Math.hypot(c.x - p.x, c.z - p.z) > 1;
  }, from);
  // The stats have rolled up to the real score.
  const score = await page.evaluate(() => window.__pickleball!.state().score);
  await expect(page.locator('.stats tr').nth(1).locator('.num')).toHaveText(score.map(String));
  // Any other menu holds the picture still; Back returns to the celebration.
  await page.getByRole('button', { name: 'Change setup' }).click();
  const still = await page.evaluate(() => window.__pickleball!.frames());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__pickleball!.frames())).toBe(still);
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Rematch' }).click();
  await page.waitForFunction(() => window.__pickleball!.screen() === null);
  expect(await page.evaluate(() => window.__pickleball!.finale())).toBeNull();
});

test('E2E-32 the next point can end the match, from the pause menu; the ending moves even with Reduce motion', async ({
  page,
}) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await startMatch(page, async (p) => {
    await matchOptions(p);
    await p.getByLabel('Scoring').selectOption('rally');
  });
  await page.keyboard.press('Escape');
  await page.getByLabel('End the match after the next point').check();
  await page.getByRole('button', { name: 'Resume' }).click();
  await expect(page.locator('#hud')).toContainText('The next point ends the match');
  await page.evaluate(() => window.__pickleball!.speed(4));
  await page.keyboard.press('KeyB'); // a person plays, serves, and the rally ends it
  await page.waitForFunction(() => window.__pickleball!.screen() === 'results', null, {
    timeout: 60_000,
  });
  const score = await page.evaluate(() => window.__pickleball!.state().score);
  expect(score.reduce((a, b) => a + b)).toBe(1);
  const from = await page.evaluate(() => window.__pickleball!.camera().pos);
  await page.waitForFunction((p) => {
    const c = window.__pickleball!.camera().pos;
    return Math.hypot(c.x - p.x, c.z - p.z) > 1;
  }, from);
  // It's for that match only.
  await page.getByRole('button', { name: 'Rematch' }).click();
  await letsPlay(page);
  await page.keyboard.press('Escape');
  await expect(page.getByLabel('End the match after the next point')).not.toBeChecked();
  expect(errors).toEqual([]);
});

test('E2E-10 players can be renamed: the name shows by them before the first point, and is never filled in again', async ({
  page,
}) => {
  test.setTimeout(75_000); // a match, a trip back to the title and a reload
  const name = page.getByLabel('Name of position 1');
  let other = '';
  await startMatch(page, async () => {
    await expect(name).toHaveValue(/^[A-Z][a-z]+$/); // a random one to start with
    await expect(page.getByLabel('Name of position 2')).toHaveValue('Bob'); // the gym's suggestion
    await page.getByLabel('Venue').selectOption('wailupe');
    // One of Wailupe's own instead. They have a Bob too, but he isn't an older man.
    const regulars = WAILUPE_PEOPLE.map((p) => `${p.name}, ${p.kind}`);
    await expect
      .poll(async () => {
        const who = await page.getByLabel('Name of position 2').inputValue();
        return `${who}, ${await page.getByLabel('Gender of position 2').inputValue()}`;
      })
      .toMatch(new RegExp(`^(${regulars.join('|')})$`));
    await page.getByLabel('Venue').selectOption('gym');
    await expect(page.getByLabel('Gender of position 2')).toHaveValue('older-man');
    await name.fill('Dan [1]'); // the brackets don't change the location
    other = await page.getByLabel('Name of position 2').inputValue();
  });
  expect(await page.evaluate(() => window.__pickleball!.venue().id)).toBe('gym');
  const tags = page.locator('#names span');
  await expect(tags).toHaveText(['Dan [1]', other]);
  await expect(tags.first()).toBeVisible();
  await page.evaluate(() => window.__pickleball!.speed(5));
  await page.keyboard.press('KeyB');
  await expect(tags.first()).toBeHidden({ timeout: 15_000 });
  // Back at the title it's random people again, and after a reload.
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Quit to title' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(name).toHaveValue(/^[A-Z][a-z]+$/);
  await name.fill('Stitch');
  await page.reload();
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(name).toHaveValue(/^[A-Z][a-z]+$/);
  await expect(name).not.toHaveValue('Stitch');
});

test('E2E-31 a player’s gender can be chosen: the random name and the figure follow', async ({
  page,
}) => {
  const name = page.getByLabel('Name of position 2');
  const gender = page.getByLabel('Gender of position 2');
  await startMatch(page, async () => {
    await expect(gender).toHaveValue('older-man'); // Bob
    await gender.selectOption('female');
    await expect(name).not.toHaveValue('Bob');
    await page.getByLabel('Gender of position 1').selectOption('Older man');
  });
  expect(await page.evaluate(() => window.__pickleball!.genders())).toEqual([
    'older-man',
    'female',
  ]);
});

test('E2E-33 halfway through a game everyone changes ends, with a window that says so', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors = watchErrors(page);
  await startMatch(page, async (p) => {
    await p.getByLabel('Red', { exact: true }).selectOption('cpu-hard');
    await p.getByLabel('Blue', { exact: true }).selectOption('cpu-easy');
    await matchOptions(p);
    await p.getByLabel('Scoring').selectOption('rally');
  });
  const box = page.locator('#switching');
  await expect(box).toBeHidden();
  const side = () => page.evaluate(() => window.__pickleball!.side(0));
  const before = await side();
  /** Slow down the moment the window shows or goes. From out here we could look too late. */
  const slowWhen = (shown: boolean, fast: number, slow: number) =>
    page.evaluate(
      ([on, quick, slowly]) => {
        const el = document.getElementById('switching')!;
        window.__pickleball!.speed(quick as number);
        new MutationObserver((_, watch) => {
          if (el.hidden === on) return;
          window.__pickleball!.speed(slowly as number);
          watch.disconnect();
        }).observe(el, { attributes: true, attributeFilter: ['hidden'] });
      },
      [shown, fast, slow],
    );
  await slowWhen(true, 20, 0.5);
  await expect(box).toBeVisible({ timeout: 90_000 });
  await expect(box).toContainText('Switching sides');
  await expect(box).toContainText('got to 6 first');
  expect(Math.max(...(await page.evaluate(() => window.__pickleball!.state().score)))).toBe(6);
  await slowWhen(false, 5, 0.3); // the names are only up for a few seconds of play
  await expect(box).toBeHidden({ timeout: 30_000 });
  expect(await side()).not.toBe(before);
  // In their new places everyone's name shows again until the serve, and the camera is back where it was.
  await expect(page.locator('#names span').first()).toBeVisible();
  await page.waitForFunction(() => window.__pickleball!.camera().pos.z > 10);
  await page.evaluate(() => window.__pickleball!.speed(5));
  await expect(page.locator('#names span').first()).toBeHidden({ timeout: 30_000 });
  expect(errors).toEqual([]);
});

test('E2E-34 each location suggests its own people', async ({ page }) => {
  await page.goto('./?location=intel');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  const names = () =>
    page
      .locator('#menus input.name')
      .evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value).sort());
  expect(await names()).toEqual(['Brian', 'Dan', 'Joe', 'Prathamesh']);
  await page.getByLabel('Venue').selectOption('wailupe');
  const wailupe = await names();
  expect(wailupe).toHaveLength(4);
  expect(wailupe).not.toContain('Prathamesh');
  // Picking a location always brings new people: nothing typed before comes back.
  const first = page.getByLabel('Name of position 1');
  await page.getByLabel('Venue').selectOption('gym');
  await first.fill('Pat');
  await page.getByLabel('Gender of position 1').selectOption('Girl');
  await page.getByLabel('Venue').selectOption('jones-farm');
  expect(await names()).toEqual(['Brian', 'Dan', 'Joe', 'Prathamesh']);
  await expect(page.getByLabel('Gender of position 1')).toHaveValue('male');
  await first.fill('Sam');
  await page.getByLabel('Venue').selectOption('wailupe');
  expect(await names()).not.toContain('Sam');
  await page.getByLabel('Venue').selectOption('jones-farm');
  expect(await names()).toEqual(['Brian', 'Dan', 'Joe', 'Prathamesh']);
  await page.getByLabel('Venue').selectOption('gym');
  expect(await names()).toContain('Bob');
  await expect(first).not.toHaveValue('Pat');
});

test('E2E-29 keys can not be changed; player 2 can still pick the numpad', async ({ page }) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Options' }).click();
  await expect(page.getByRole('button', { name: /Player 1|Reset keys/ })).toHaveCount(0);
  await page.getByLabel('Player 2 keys').selectOption('numpad');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'How to play' }).click();
  await page.locator('summary', { hasText: 'Keyboard' }).click();
  await expect(page.locator('.help table')).toContainText('Num 1');
  await expect(page.getByText(/No number pad\?/)).toBeVisible();
});

test('E2E-11 audio starts after the first key press', async ({ page }) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.ready === true);
  await page.keyboard.press('KeyW');
  await page.waitForFunction(() => window.__pickleball!.audio() === 'running');
});

test('E2E-12 the key test screen shows held keys', async ({ page }) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByRole('button', { name: 'Key test' }).click();
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await page.keyboard.down('KeyB');
  await expect(page.locator('.keys kbd')).toHaveCount(3);
  await expect(page.locator('.keys')).toContainText('most at once: 3');
  await page.keyboard.up('KeyW');
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyB');
});

test('E2E-14 the character models load and the players use them, with no errors', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await startMatch(page, async (p) => {
    await p.getByRole('radio', { name: /Doubles/ }).click();
  });
  await page.waitForFunction(() => window.__pickleball!.assets().state === 'loaded');
  expect(await page.evaluate(() => window.__pickleball!.assets().modelPlayers)).toBe(true);
  const start = await page.evaluate(() => window.__pickleball!.frames());
  await page.waitForFunction((n) => window.__pickleball!.frames() > n + 20, start);
  expect(errors).toEqual([]);
});

test('E2E-15 recorded paddle sounds are ready after the first key press', async ({ page }) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.assets().state === 'loaded', null, {
    timeout: 30_000,
  });
  await page.keyboard.press('Enter'); // a key press unlocks audio
  await page.waitForFunction(() => window.__pickleball!.assets().samples >= 2, null, {
    timeout: 15_000,
  });
});

test('E2E-16 four Switch controllers: listed in setup, each player moves, + pauses', async ({
  page,
}) => {
  test.setTimeout(90_000); // four players and a match start: slow on CI's software renderer
  if (process.env.E2E_SLOW) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
  }
  await plugInPads(page, [
    'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)',
    'Joy-Con L+R (STANDARD GAMEPAD Vendor: 057e Product: 2009)',
    'Joy-Con (L) (STANDARD GAMEPAD Vendor: 057e Product: 2006)',
    'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)',
  ]);
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  // Let the models finish loading first, so they don't rebuild the scene mid-test.
  await page.waitForFunction(() => window.__pickleball!.assets().state !== 'loading', null, {
    timeout: 60_000,
  });
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('radio', { name: /Doubles/ }).click();
  await expect(page.getByText('Gamepad 2 = Joy-Con pair')).toBeVisible();
  await expect(page.getByText('Gamepad 3 = Joy-Con (L), sideways')).toBeVisible();
  const selects = page.locator('.slot .field select');
  for (let i = 0; i < 4; i++) await selects.nth(i).selectOption(`pad${i}`);
  await page.getByRole('button', { name: 'Start match' }).click();
  // The controls screen shows each controller's own buttons.
  await page.waitForFunction(() => window.__pickleball!.screen() === 'ready');
  await expect(page.locator('.ready-card')).toHaveCount(4);
  await expect(page.locator('.ready-card').nth(0)).toContainText('Pro Controller');
  await expect(page.locator('.ready-card').nth(2)).toContainText('bottom button');
  await letsPlay(page);
  const stickUp = (y: number) =>
    page.evaluate((v) => {
      for (const p of (window as unknown as { __pads: { axes: number[] }[] }).__pads) p.axes[1] = v;
    }, y);
  // The server (player 1, Gamepad 1) serves with B (bottom button).
  expect(await page.evaluate(() => window.__pickleball!.state().server)).toBe(0);
  await padButton(page, 0, 0, true);
  await page.waitForFunction(() => window.__pickleball!.state().phase === 'inPlay');
  await padButton(page, 0, 0, false);
  // Movement assist off (M), so only the sticks move people; then every stick moves its player.
  await page.keyboard.press('m');
  const before = await page.evaluate(() => window.__pickleball!.positions());
  await stickUp(-1);
  await page.waitForTimeout(500);
  const after = await page.evaluate(() => window.__pickleball!.positions());
  for (let i = 0; i < 4; i++)
    expect(Math.hypot(after[i]!.x - before[i]!.x, after[i]!.z - before[i]!.z)).toBeGreaterThan(0.2);
  // + on the third controller (a single Joy-Con) pauses.
  await stickUp(0);
  await padButton(page, 2, 9, true);
  await page.waitForFunction(() => window.__pickleball!.paused());
  // Still holding +: the pause menu must not take the same press as "resume".
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__pickleball!.paused())).toBe(true);
  // Let go and press again: resumes.
  await padButton(page, 2, 9, false);
  await page.waitForTimeout(300);
  await padButton(page, 2, 9, true);
  await page.waitForFunction(() => !window.__pickleball!.paused());
});

test('E2E-17 before a match: the controls screen lists each person; Esc or the button starts play', async ({
  page,
}) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.getByRole('radio', { name: /Doubles/ }).click();
  await page.getByLabel('Blue team · blue shirt').selectOption('kb2');
  await page.getByRole('button', { name: 'Start match' }).click();
  await page.waitForFunction(() => window.__pickleball!.screen() === 'ready');
  // Not rendering while it shows.
  const f = await page.evaluate(() => window.__pickleball!.frames());
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.__pickleball!.frames())).toBe(f);
  const cards = page.locator('.ready-card');
  await expect(cards).toHaveCount(2);
  await expect(cards.nth(0)).toContainText('Player 1 · keyboard');
  await expect(cards.nth(0)).toContainText('Red team');
  await expect(cards.nth(0)).toContainText('white ring');
  await expect(cards.nth(1)).toContainText('Player 2 · keyboard');
  await expect(cards.nth(1)).toContainText('Blue team');
  await expect(cards.nth(1)).toContainText('pink ring');
  await expect(cards.nth(0).locator('kbd')).toContainText(['W A S D', 'V', 'B', 'N', 'P or Esc']);
  await page.keyboard.press('Escape');
  await page.waitForFunction(
    () => window.__pickleball!.screen() === null && !window.__pickleball!.paused(),
  );
  // A different ring colour under each person, none under the CPUs.
  expect(await page.evaluate(() => window.__pickleball!.rings())).toEqual([
    0xffffff,
    null,
    0xff4fd8,
    null,
  ]);
});

test('E2E-18 the frame rate shows with F and from the pause menu, and is remembered', async ({
  page,
}) => {
  await startMatch(page);
  expect((await page.evaluate(() => window.__pickleball!.perf())).visible).toBe(false);
  await page.keyboard.press('KeyF');
  await page.waitForFunction(() => /\d+ fps/.test(window.__pickleball!.perf().text));
  await expect(page.locator('#perf canvas')).toBeVisible();
  await expect(page.locator('#perf')).toContainText(/\d+ draws · \d+k tris · \d+% resolution/);
  await page.keyboard.press('KeyF');
  expect((await page.evaluate(() => window.__pickleball!.perf())).visible).toBe(false);
  await page.keyboard.press('Escape');
  await page.getByLabel(/Show frame rate/).check();
  await page.getByRole('button', { name: 'Options' }).click();
  await expect(page.getByLabel(/Show frame rate/)).toHaveCount(0); // just the one place
  await page.reload();
  await page.waitForFunction(() => window.__pickleball?.perf().visible === true);
});

test('E2E-19 players differ in height and build; Body variety at zero makes them all the same', async ({
  page,
}) => {
  await startMatch(page);
  const bodies = await page.evaluate(() => window.__pickleball!.bodies());
  expect(new Set(bodies.map((b) => b.height.toFixed(4))).size).toBe(bodies.length);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Options' }).click();
  await page.getByLabel(/Body variety/).fill('0');
  await page.getByRole('button', { name: 'Done' }).click();
  await page.getByRole('button', { name: 'Restart match' }).click();
  await letsPlay(page);
  const same = await page.evaluate(() => window.__pickleball!.bodies());
  for (const b of same) expect(b).toEqual({ height: 1, width: 1 });
});

test('E2E-20 the server steps sideways holding the ball, then one key drops and serves it', async ({
  page,
}) => {
  await startMatch(page);
  const look = () =>
    page.evaluate(() => {
      const pb = window.__pickleball!;
      return { ...pb.state(), x: pb.positions()[0]!.x };
    });
  const before = await look();
  expect(before.phase).toBe('preServe');
  await page.keyboard.down('KeyD');
  await page.waitForFunction((x) => window.__pickleball!.positions()[0]!.x > x + 0.5, before.x);
  await page.keyboard.up('KeyD');
  const moved = await look();
  expect(moved.ball.y).toBeCloseTo(before.ball.y, 3); // still in the hand
  expect(moved.ball.x - moved.x).toBeCloseTo(before.ball.x - before.x, 3);
  await page.evaluate(() => window.__pickleball!.speed(0.1));
  await page.keyboard.press('KeyB');
  await page.waitForFunction(() => window.__pickleball!.state().dropped);
  await page.waitForFunction(() => window.__pickleball!.state().phase === 'inPlay');
  expect((await look()).message).toContain('Deep serve');
});

test('E2E-21 with reduced motion the title screen stays still', async ({ page }) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.waitForFunction(() => window.__pickleball!.assets().state !== 'loading');
  const idle = await page.evaluate(() => window.__pickleball!.frames());
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__pickleball!.frames())).toBe(idle);
});

test('E2E-22 a singles match plays at the gym and the crowd cheers, without errors', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await startMatch(page);
  await page.waitForFunction(() => window.__pickleball!.assets().state === 'loaded');
  await page.evaluate(() => window.__pickleball!.scenery('cheer'));
  await page.waitForFunction(() => window.__pickleball!.venue().cheer > 0.2);
  await page.keyboard.press('KeyB');
  await page.waitForFunction(() => window.__pickleball!.shots() >= 1);
  expect(errors).toEqual([]);
});

test('E2E-23 on the beach whales show and the sun moves, without errors', async ({ page }) => {
  const errors = watchErrors(page);
  await startMatch(page, async (p) => {
    await p.getByLabel('Venue').selectOption('tropical');
  });
  await page.evaluate(() => {
    window.__pickleball!.scenery('breach');
    window.__pickleball!.scenery(0.75);
  });
  await page.waitForFunction(() => {
    const i = window.__pickleball!.venue().island!;
    return i.whale === 'breach' && i.phase > 0.75;
  });
  expect(errors).toEqual([]);
});

for (const [link, venue] of [
  ['wailupe', 'wailupe'],
  ['intel', 'jones-farm'],
] as const)
  test(`E2E-24 the /${link} link opens there, and a singles match plays without errors`, async ({
    page,
  }) => {
    const errors = watchErrors(page);
    await page.goto(`./${link}/`);
    await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
    expect(await page.evaluate(() => window.__pickleball!.venue().id)).toBe(venue);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByLabel('Venue')).toHaveValue(venue); // the default choice too
    await page.getByRole('radio', { name: /Singles/ }).click();
    await page.getByRole('button', { name: 'Start match' }).click();
    await letsPlay(page);
    const n = await page.evaluate(() => window.__pickleball!.frames());
    await page.keyboard.press('KeyB');
    await page.waitForFunction((f) => window.__pickleball!.frames() > f + 5, n);
    expect(errors).toEqual([]);
  });

test('E2E-25 without a link the title is at one of the locations, and setup starts with it', async ({
  page,
}) => {
  await page.goto('./');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  const venue = await page.evaluate(() => window.__pickleball!.venue().id);
  expect(['gym', 'tropical', 'wailupe', 'jones-farm']).toContain(venue);
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.getByLabel('Venue')).toHaveValue(venue);
});

for (const venue of ['tropical', 'wailupe', 'jones-farm'])
  test(`E2E-26 doubles can be played at ${venue}`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto(`./?location=${venue}`);
    await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await page.getByRole('radio', { name: /Doubles/ }).click();
    await expect(page.getByLabel('Venue')).toHaveValue(venue);
    await page.getByRole('button', { name: 'Start match' }).click();
    await letsPlay(page);
    expect(await page.evaluate(() => window.__pickleball!.state().players)).toBe(4);
    expect(await page.evaluate(() => window.__pickleball!.venue().id)).toBe(venue);
    await page.keyboard.press('KeyB');
    await page.waitForFunction(() => window.__pickleball!.shots() >= 1);
    expect(errors).toEqual([]);
  });

test('E2E-30 the janitor, the parakeets and the helicopter come by, without errors', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await startMatch(page);
  await page.waitForFunction(() => window.__pickleball!.assets().state === 'loaded');
  for (const venue of ['gym', 'wailupe', 'jones-farm']) {
    while ((await page.evaluate(() => window.__pickleball!.venue().id)) !== venue)
      await page.keyboard.press('BracketRight');
    await page.evaluate(() => window.__pickleball!.scenery('rare'));
    await page.waitForFunction(() => window.__pickleball!.venue().rare);
    const n = await page.evaluate(() => window.__pickleball!.frames());
    await page.waitForFunction((f) => window.__pickleball!.frames() > f + 3, n);
  }
  expect(errors).toEqual([]);
});

test('E2E-27 the title has a Credits screen with everyone and the version on it', async ({
  page,
}) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'Credits' }).click();
  const panel = page.locator('.panel');
  for (const name of ['Claude and Dan', 'bmccoy2', 'CC BY 4.0', 'Quaternius', 'Geological Survey'])
    await expect(panel).toContainText(name);
  const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };
  await expect(panel).toContainText(`Version ${version}`);
  await page.getByRole('button', { name: 'Done' }).click();
  await page.waitForFunction(() => window.__pickleball!.screen() === 'title');
});

test('E2E-28 the location can change in the middle of a match, which carries on', async ({
  page,
}) => {
  const errors = watchErrors(page);
  await startMatch(page);
  const venue = () => page.evaluate(() => window.__pickleball!.venue().id);
  expect(await venue()).toBe('gym');
  const before = await page.evaluate(() => window.__pickleball!.state());
  await page.keyboard.press('BracketLeft');
  expect(await venue()).toBe('jones-farm');
  const after = await page.evaluate(() => window.__pickleball!.state());
  expect([after.phase, after.score, after.server]).toEqual([
    before.phase,
    before.score,
    before.server,
  ]);
  expect(await page.evaluate(() => window.__pickleball!.paused())).toBe(false);
  await page.evaluate(() => window.__pickleball!.scenery('jet'));
  await page.waitForFunction(() => window.__pickleball!.venue().jet);
  await page.keyboard.press('BracketRight');
  expect(await venue()).toBe('gym');
  expect(errors).toEqual([]);
});

test('E2E-35 every menu works with a controller alone: A selects, B goes back', async ({
  page,
}) => {
  await plugInPads(page, ['Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e)']);
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  const [A, B, UP, DOWN, LEFT, RIGHT] = [0, 1, 12, 13, 14, 15] as const;
  // Let the models finish loading first, so they don't hold the page up mid-test.
  await page.waitForFunction(() => window.__pickleball!.assets().state === 'loaded');
  /** The menus look at the buttons now and then: wait until they have (twice a look). */
  const seen = async () => {
    const reads = () => (window as unknown as { __padReads: number }).__padReads;
    const from = await page.evaluate(reads);
    await page.waitForFunction(
      (n) => (window as unknown as { __padReads: number }).__padReads > n + 4,
      from,
    );
  };
  const tap = async (button: number) => {
    await padButton(page, 0, button, true);
    await seen();
    await padButton(page, 0, button, false);
    await seen();
  };
  const focused = page.locator(':focus');
  const screen = (name: string) =>
    page.waitForFunction((n) => window.__pickleball!.screen() === n, name);
  await expect(focused).toHaveText('Play');
  await tap(DOWN);
  await tap(DOWN);
  await expect(focused).toHaveText('Options');
  await tap(A);
  await screen('options');
  // Left and right change a list or a slider.
  const keys = page.getByLabel('Player 2 keys');
  await keys.focus();
  await tap(RIGHT);
  await expect(keys).toHaveValue('numpad');
  await tap(LEFT);
  await expect(keys).toHaveValue('laptop');
  const volume = page.getByLabel('Volume');
  await volume.focus();
  await tap(LEFT);
  await expect(volume).toHaveValue('0.7');
  await tap(UP);
  await expect(focused).toHaveText('Key test');
  await tap(B);
  await screen('title');
  await tap(A); // Play has focus again
  await screen('setup');
  await page.getByRole('button', { name: 'Start match' }).focus();
  await tap(A);
  await screen('ready');
  await tap(A);
  await page.waitForFunction(() => !window.__pickleball!.paused());
});

test('E2E-36 everything in Options is remembered after a reload', async ({ page }) => {
  const open = async () => {
    await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
    await page.getByRole('button', { name: 'Options' }).click();
  };
  await page.goto('./?location=gym');
  await open();
  const boxes = page.getByRole('checkbox');
  const lists = page.getByRole('combobox');
  const sliders = page.getByRole('slider');
  const read = async () => ({
    boxes: await boxes.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).checked)),
    lists: await lists.evaluateAll((els) => els.map((e) => (e as HTMLSelectElement).value)),
    sliders: await sliders.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value)),
  });
  const before = await read();
  expect([before.boxes.length, before.lists.length, before.sliders.length]).toEqual([6, 7, 3]);
  // Change every one of them.
  for (const box of await boxes.all()) await box.click();
  for (const list of await lists.all()) {
    const now = await list.inputValue();
    const values = await list
      .locator('option')
      .evaluateAll((els) => els.map((e) => (e as HTMLOptionElement).value));
    await list.selectOption(values.find((v) => v !== now)!);
  }
  for (const slider of await sliders.all()) await slider.fill('0.25');
  const changed = await read();
  expect(changed.boxes).toEqual(before.boxes.map((b) => !b));
  changed.lists.forEach((v, i) => expect(v).not.toBe(before.lists[i]));
  expect(changed.sliders).toEqual(['0.25', '0.25', '0.25']);
  await page.reload();
  await open();
  expect(await read()).toEqual(changed);
});

test('E2E-37 the person receiving is told so, and the picture fills the window when its size changes', async ({
  page,
}) => {
  await startMatch(page, async (p) => {
    await p.getByLabel('Red', { exact: true }).selectOption('cpu-easy');
    await p.getByLabel('Blue', { exact: true }).selectOption('kb1');
  });
  await expect(page.locator('#prompt')).toContainText('You receive');
  await page.keyboard.press('Escape'); // paused, it's drawn again just the once
  await page.setViewportSize({ width: 700, height: 800 });
  const canvas = page.locator('#app canvas');
  await expect.poll(() => canvas.boundingBox()).toEqual({ x: 0, y: 0, width: 700, height: 800 });
  const [w, h] = await canvas.evaluate((c) => [
    (c as HTMLCanvasElement).width,
    (c as HTMLCanvasElement).height,
  ]);
  expect(w! / h!).toBeCloseTo(700 / 800, 1); // not stretched
});

test('E2E-44 a computer has no touch controls, and is never asked to turn', async ({ page }) => {
  await startMatch(page);
  await expect(page.locator('#touch')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Pause' })).toHaveText('❚❚ Pause');
  await page.setViewportSize({ width: 600, height: 800 });
  await expect(page.locator('#rotate')).toBeHidden();
  expect(await page.evaluate(() => window.__pickleball!.paused())).toBe(false);
});

test('E2E-49 Match setup: a box for each team, and options folded away until they’re wanted', async ({
  page,
}) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Start match' })).toBeFocused();
  // In view, however short the window; and so is the top of the screen.
  await expect(page.getByRole('button', { name: 'Start match' })).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('heading', { name: 'Match setup' })).toBeInViewport();
  for (const team of ['Red', 'Blue']) {
    const box = page.getByRole('group', { name: `${team} team` });
    await expect(box.locator('.slot')).toHaveCount(2);
    const [r, g, b] = await box.evaluate((el) =>
      getComputedStyle(el).borderColor.match(/\d+/g)!.map(Number),
    );
    expect(team === 'Red' ? r! > b! && r! > g! : b! > r! && b! > g!, team).toBe(true);
  }
  const points = page.getByLabel('Game to');
  await expect(points).toBeHidden();
  await expect(page.locator('summary')).toContainText('11 points · side-out scoring · 1 game');
  await matchOptions(page);
  await expect(points.locator('option')).toHaveText(['5 points', '11 points', '15 points']);
  await points.selectOption('5');
  await expect(page.locator('summary')).toContainText('5 points');
  // Changing something else leaves them open, and you where you were.
  const partner = page.getByLabel('Red team · yellow shirt');
  await partner.focus();
  await partner.selectOption('cpu-hard');
  await expect(points).toBeVisible();
  await expect(points).toHaveValue('5');
  await expect(page.getByLabel('Red team · yellow shirt')).toBeFocused();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(points).toBeHidden();
});

test('E2E-50 How to play: sections closed at first, and the keys of the layout in use', async ({
  page,
}) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.getByRole('button', { name: 'How to play' }).click();
  const titles = page.locator('.help summary');
  await expect(titles).toHaveText([
    'Keyboard',
    'Controllers',
    'Shots',
    'Serving and receiving',
    'Rules to know',
  ]);
  await expect(page.locator('.help details[open]')).toHaveCount(0);
  await expect(page.locator('.help table')).toBeHidden();
  await titles.first().click();
  await expect(page.locator('.help table')).toBeVisible();
  await expect(page.locator('.help table')).toContainText('K');
  // By keyboard too.
  await titles.nth(1).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.help details[open]')).toHaveCount(2);
});

test('E2E-51 names before the first point have their team’s colour beside them', async ({
  page,
}) => {
  await page.goto('./?location=gym');
  await page.waitForFunction(() => window.__pickleball?.screen() === 'title');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await letsPlay(page);
  await expect(page.locator('#names span').first()).toBeVisible();
  const lines = await page
    .locator('#names span')
    .evaluateAll((els) => els.map((e) => getComputedStyle(e).borderLeftColor));
  expect(lines).toHaveLength(4);
  expect([lines[0], lines[2]]).toEqual([lines[1], lines[3]]);
  expect(lines[0]).not.toBe(lines[2]);
});
