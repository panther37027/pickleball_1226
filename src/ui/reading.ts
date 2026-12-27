/** The two menu screens that are only there to be read: How to play, and Credits. */
import { P1_KEYS, keyName } from '../input/bindings';
import { CREDITS, LICENCE_URLS, MADE_BY } from './credits';
import { fold, h } from './dom';
import { type P2Layout, p2KeysFor } from './settings';

/** `done` is the row with the button that leaves. */
export function creditsScreen(done: HTMLElement): HTMLElement {
  const link = (text: string, url?: string) =>
    url ? h('a', { href: url, target: '_blank', rel: 'noreferrer' }, text) : text;
  return h(
    'div',
    { class: 'panel wide help' },
    h('h2', {}, 'Credits'),
    h('p', { class: 'made-by' }, 'Pickleball 1226, made by ', h('strong', {}, MADE_BY)),
    h('p', { class: 'hint' }, `Version ${__APP_VERSION__}`),
    h('h3', {}, 'With thanks to'),
    h(
      'ul',
      { class: 'credits' },
      ...CREDITS.map((c) =>
        h(
          'li',
          {},
          `${c.what}: `,
          link(c.who, c.url),
          ...(c.licence ? [' (', link(c.licence, LICENCE_URLS[c.licence]), ')'] : []),
          c.note ? `, ${c.note}` : '',
        ),
      ),
    ),
    h(
      'p',
      { class: 'hint' },
      'The bird calls are synthesized imitations. The courts are inspired by real places, which don’t sponsor or endorse this game.',
    ),
    done,
  );
}

const list = (...items: string[]) => h('ul', {}, ...items.map((text) => h('li', {}, text)));

/** The help for this device: the keys (with player 2's layout) and controllers, or touch. */
export function helpScreen(layout: P2Layout | 'touch', done: HTMLElement): HTMLElement {
  const touch = layout === 'touch';
  return h(
    'div',
    { class: 'panel wide help' },
    h('h2', {}, 'How to play'),
    h(
      'p',
      {},
      `Get to the ball and ${touch ? 'tap a shot button' : 'press a shot key'} just before it reaches you. Hold a direction as you hit to aim: toward the net for deeper, or left or right.`,
    ),
    ...(layout === 'touch' ? [touchHelp()] : [keyHelp(layout), controllerHelp()]),
    fold(
      'Shots',
      false,
      list(
        'Dink: soft, just over the net. From the back of the court it’s a drop shot.',
        'Drive: hard and low. Near the net, a high ball becomes a smash.',
        'Lob: high and deep, over players at the net.',
        'Timing: each shot is called perfect, good, early or late. Early or late ones drift off to the side.',
        'The yellow ring shows where the ball will land.',
      ),
    ),
    fold(
      'Serving and receiving',
      false,
      list(
        `To serve, move left or right to line up, then ${touch ? 'tap' : 'press'} a shot: Dink is soft, Drive is deep, Lob is high.`,
        'Serve diagonally, past the kitchen (the zone by the net) and its line.',
        'To receive, move left or right to get ready, and let the serve bounce.',
      ),
    ),
    fold(
      'Rules to know',
      false,
      list(
        'Two bounces: the serve must bounce before it’s returned, and the return must bounce too. After that, you can hit the ball in the air.',
        'Kitchen: don’t hit the ball in the air while you’re in it, or step in just after. Once it has bounced, you can.',
        'Scoring: only the serving team scores, unless you pick rally scoring. Win by 2.',
        'Changing ends: teams swap sides halfway through each game.',
      ),
    ),
    done,
  );
}

function touchHelp(): HTMLElement {
  return fold(
    'Touch controls',
    false,
    list(
      'Left thumb: drag anywhere on the left side to move and aim.',
      'Right thumb: tap Dink, Drive or Lob.',
      'Top right: pause, or change the camera.',
      'When you aren’t steering, you drift toward the ball. To stop that, turn off Movement assist in Options.',
      'You’re the player with the white ring.',
      'A paired controller or keyboard works too.',
    ),
  );
}

function keyHelp(layout: P2Layout): HTMLElement {
  const k1 = P1_KEYS;
  const k2 = p2KeysFor(layout);
  const row = (label: string, a: string, b: string) =>
    h('tr', {}, h('th', {}, label), h('td', {}, a), h('td', {}, b));
  return fold(
    'Keyboard',
    false,
    h(
      'table',
      {},
      h('tr', {}, h('th', {}, ''), h('th', {}, 'Player 1'), h('th', {}, 'Player 2')),
      row(
        'Move and aim',
        `${keyName(k1.up)} ${keyName(k1.left)} ${keyName(k1.down)} ${keyName(k1.right)}`,
        `${keyName(k2.up)} ${keyName(k2.left)} ${keyName(k2.down)} ${keyName(k2.right)}`,
      ),
      row('Dink', keyName(k1.dink), keyName(k2.dink)),
      row('Drive', keyName(k1.drive), keyName(k2.drive)),
      row('Lob', keyName(k1.lob), keyName(k2.lob)),
    ),
    list(
      layout === 'numpad'
        ? 'No number pad? Options has Player 2 keys for a laptop: K, L and ;'
        : 'Player 2 can use a number pad instead: see Options.',
      'Esc or P: pause. C: camera. F: frame rate.',
      'When you aren’t steering, you drift toward the ball. M turns that off or on.',
      'Each person has a ring under their feet: white, then pink, cyan and lavender.',
    ),
  );
}

function controllerHelp(): HTMLElement {
  return fold(
    'Controllers',
    false,
    list(
      'Up to four. Connect each one, press a button on it, then pick Gamepad 1 to 4 in Match setup.',
      'Move and aim: left stick or D-pad.',
      'Xbox: A dink, X drive, Y lob, Start to pause.',
      'Switch: B dink, Y drive, X lob, + or − to pause. In menus, A selects and B goes back.',
      'Switch controllers pair over Bluetooth: hold the small sync button until the lights run. Use Chrome or Edge.',
      'A pair of Joy-Cons is one controller. A single one is held sideways. Switch 2 Joy-Cons may not work.',
    ),
  );
}
