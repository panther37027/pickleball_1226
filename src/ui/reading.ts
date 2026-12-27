/** The two menu screens that are only there to be read: How to play, and Credits. */
import { P1_KEYS, keyName } from '../input/bindings';
import { CREDITS, LICENCE_URLS, MADE_BY } from './credits';
import { h } from './dom';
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
      `Move toward the ball and ${touch ? 'tap' : 'press'} a shot ${touch ? 'button' : 'key'} just before it reaches you. Hold a direction while you hit to aim: toward the net goes deeper, left or right goes that way. The yellow ring shows where the ball will land. ${touch ? 'You have a white ring under your feet.' : 'Each person has a coloured ring under their feet (white for the first, then pink, cyan, lavender).'}`,
    ),
    ...(layout === 'touch' ? touchHelp() : keyHelp(layout)),
    h('h3', {}, 'Shots'),
    h(
      'ul',
      {},
      h('li', {}, 'Dink: a soft shot into the kitchen. From deep it becomes a drop shot.'),
      h('li', {}, 'Drive: hard and low. Near the net it is a speed-up; on a high ball, a smash.'),
      h('li', {}, 'Lob: high and deep, over players at the net.'),
      h(
        'li',
        {},
        'Timing shows after each shot: perfect, good, early (pulls cross-court) or late (pushes down the line).',
      ),
    ),
    h('h3', {}, 'Rules that catch people out'),
    h(
      'ul',
      {},
      h('li', {}, 'Serve diagonally, past the kitchen. A serve on the kitchen line is short.'),
      h(
        'li',
        {},
        'Two-bounce rule: the return of serve and the third shot must bounce before anyone volleys.',
      ),
      h(
        'li',
        {},
        'No volleys from the kitchen (the zone by the net), and do not step in right after a volley.',
      ),
      h(
        'li',
        {},
        'Only the serving side scores (unless you pick rally scoring). Games go to 11, win by 2.',
      ),
    ),
    touch
      ? null
      : h(
          'p',
          { class: 'hint' },
          'Keys during a match: P or Esc pause · C camera · M movement assist · F frame rate.',
        ),
    done,
  );
}

function touchHelp(): HTMLElement[] {
  return [
    h(
      'ul',
      {},
      h('li', {}, 'Left thumb: touch anywhere on the left and drag, to move and to aim.'),
      h('li', {}, 'Right thumb: the Dink, Drive and Lob buttons.'),
      h(
        'li',
        {},
        'You drift toward the ball by yourself when you aren’t steering (Movement assist, in Options).',
      ),
      h('li', {}, 'A paired controller or keyboard works too.'),
      h(
        'li',
        {},
        'On an iPhone or iPad, to play without Safari’s bars: Share, then Add to Home Screen, and open the game from there. On Android, use Full screen on the title screen.',
      ),
    ),
  ];
}

function keyHelp(layout: P2Layout): HTMLElement[] {
  const k1 = P1_KEYS;
  const k2 = p2KeysFor(layout);
  const row = (label: string, a: string, b: string) =>
    h('tr', {}, h('th', {}, label), h('td', {}, a), h('td', {}, b));
  const table = h(
    'table',
    {},
    h('tr', {}, h('th', {}, ''), h('th', {}, 'Player 1'), h('th', {}, 'Player 2')),
    row(
      'Move',
      `${keyName(k1.up)} ${keyName(k1.left)} ${keyName(k1.down)} ${keyName(k1.right)}`,
      `${keyName(k2.up)} ${keyName(k2.left)} ${keyName(k2.down)} ${keyName(k2.right)}`,
    ),
    row('Dink / drop', keyName(k1.dink), keyName(k2.dink)),
    row('Drive / smash', keyName(k1.drive), keyName(k2.drive)),
    row('Lob', keyName(k1.lob), keyName(k2.lob)),
  );
  return [
    table,
    h(
      'p',
      {},
      'Gamepad: left stick or D-pad to move; bottom button dink, left button drive, top button lob; Start to pause. On an Xbox pad that is A / X / Y; on a Switch controller B / Y / X and + to pause.',
    ),
    h('h3', {}, 'Switch controllers (up to four players)'),
    h(
      'ul',
      {},
      h(
        'li',
        {},
        'Pair each one in your computer’s Bluetooth settings: hold the small sync button (on the rail of a Joy-Con, on top of a Pro Controller) until the lights run.',
      ),
      h(
        'li',
        {},
        'Use Chrome or Edge. Press a button on each controller so the browser sees it, then pick “Gamepad 1–4” for each player in Match setup.',
      ),
      h(
        'li',
        {},
        'A Pro Controller is one player. A left and right Joy-Con connected together count as one controller (the browser joins them). A Joy-Con on its own is held sideways.',
      ),
      h(
        'li',
        {},
        'Menus: A to select, B to go back. In a match, + (or − on a left Joy-Con) pauses.',
      ),
      h(
        'li',
        {},
        'Switch 2 Joy-Con don’t pair as ordinary Bluetooth controllers, so they may not work.',
      ),
    ),
  ];
}
