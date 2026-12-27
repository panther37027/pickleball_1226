/**
 * On an iPhone or iPad only a page opened from the Home Screen loses Safari's bars, and only the
 * person can put it there: this works out whether to offer, and says how.
 */
import { h } from './dom';

export type AppleDevice = 'iPhone' | 'iPad';

/** The device to show the steps for, or null where they'd be no use. */
export function homeScreenDevice(o: {
  userAgent: string;
  touchPoints: number;
  /** Opened from the Home Screen already. */
  standalone: boolean;
  /** Inside another page (the preview): that page would be added, not the game. */
  framed: boolean;
}): AppleDevice | null {
  const ua = o.userAgent;
  if (o.standalone || o.framed) return null;
  // Every browser there is Safari underneath, but the others name themselves, and an app's own
  // built-in browser leaves out one of these two.
  if (!/Version\/.*Safari\//.test(ua) || /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(ua))
    return null;
  if (/iPhone/.test(ua)) return 'iPhone';
  // An iPad says it's a Mac, but no Mac has a touchscreen.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && o.touchPoints > 1)) return 'iPad';
  return null;
}

/** The steps. Safari's buttons move about between versions and settings, so each covers both. */
export function homeScreenSteps(device: AppleDevice): HTMLElement {
  const share = h('span', { class: 'share-icon', role: 'img', 'aria-label': 'the Share icon' });
  const b = (text: string) => h('strong', {}, text);
  return h(
    'ol',
    { class: 'steps' },
    h(
      'li',
      {},
      'Tap ',
      b('Share'),
      ' ',
      share,
      device === 'iPhone'
        ? '. If you don’t see it, tap the menu button by the web address first.'
        : ', by the web address.',
    ),
    h(
      'li',
      {},
      'Scroll down and tap ',
      b('Add to Home Screen'),
      '. If it isn’t there, tap ',
      b('View More'),
      ' or ',
      b('Edit Actions'),
      '.',
    ),
    h('li', {}, 'Leave ', b('Open as Web App'), ' on, if you see it, and tap ', b('Add'), '.'),
    h('li', {}, 'Open ', b('Pickleball'), ' from your Home Screen.'),
  );
}
