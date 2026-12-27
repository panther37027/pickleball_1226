import { describe, expect, it } from 'vitest';
import { homeScreenDevice } from '../../src/ui/homeScreen';
import { defaultSettings, parseSettings } from '../../src/ui/settings';

const SAFARI = 'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const device = (userAgent: string, o = {}) =>
  homeScreenDevice({ userAgent, touchPoints: 5, standalone: false, framed: false, ...o });

describe('Add to Home Screen', () => {
  it('APP-01 is offered in Safari on an iPhone or iPad, and nowhere else', () => {
    expect(device(`${IPHONE} ${SAFARI}`)).toBe('iPhone');
    expect(device(`Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) ${SAFARI}`)).toBe('iPad');
    expect(device(`${MAC} ${SAFARI}`)).toBe('iPad'); // which says it's a Mac
    expect(device(`${MAC} ${SAFARI}`, { touchPoints: 0 })).toBeNull(); // and a real one
    // Other browsers, and the one inside an app.
    expect(
      device(`${IPHONE} AppleWebKit/605.1.15 CriOS/143.0 Mobile/15E148 Safari/604.1`),
    ).toBeNull();
    expect(device(`${IPHONE} ${SAFARI} EdgiOS/143.0`)).toBeNull();
    expect(device(`${IPHONE} AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148`)).toBeNull();
    expect(
      device('Mozilla/5.0 (Linux; Android 16; Pixel 9) Chrome/143.0 Mobile Safari/537.36'),
    ).toBeNull();
  });

  it('APP-02 isn’t offered once the game is on the Home Screen, or inside another page', () => {
    expect(device(`${IPHONE} ${SAFARI}`, { standalone: true })).toBeNull();
    expect(device(`${IPHONE} ${SAFARI}`, { framed: true })).toBeNull();
  });

  it('APP-03 “Don’t show again” is remembered', () => {
    expect(defaultSettings().homeScreenTip).toBe(true);
    expect(parseSettings(JSON.stringify({ homeScreenTip: false })).homeScreenTip).toBe(false);
    expect(parseSettings(JSON.stringify({ homeScreenTip: 'no' })).homeScreenTip).toBe(true);
  });
});
