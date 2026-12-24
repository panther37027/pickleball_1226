/**
 * Where to play: links that open the game at one location (…/gym, or ?location=gym), and a random
 * location otherwise. Pure logic, so it can be tested; vite.config.ts makes a page for each link.
 */
import { VENUE_CHOICES, type VenueId } from './setup';

/** Every name that works in a link, and where it goes. */
export const LOCATION_LINKS: Readonly<Record<string, VenueId>> = {
  gym: 'gym',
  hillside: 'gym',
  tropical: 'tropical',
  beach: 'tropical',
  hawaii: 'tropical',
  wailupe: 'wailupe',
  'jones-farm': 'jones-farm',
  jonesfarm: 'jones-farm',
  jones: 'jones-farm',
  intel: 'jones-farm',
};

const find = (name: string | null | undefined): VenueId | null =>
  LOCATION_LINKS[(name ?? '').trim().toLowerCase()] ?? null;

/** The location a link asks for: ?location=gym, the end of the path (/gym), or #gym. */
export function locationFromUrl(url: {
  pathname: string;
  search: string;
  hash: string;
}): VenueId | null {
  const last = url.pathname
    .split('/')
    .filter((s) => s && s !== 'index.html')
    .pop();
  return (
    find(new URLSearchParams(url.search).get('location')) ??
    find(last) ??
    find(url.hash.replace(/^#\/?/, ''))
  );
}

/** Any location, each as likely as the others. `r` is a random number, 0 ≤ r < 1. */
export const randomLocation = (r: number): VenueId =>
  VENUE_CHOICES[Math.min(VENUE_CHOICES.length - 1, Math.floor(r * VENUE_CHOICES.length))]!.value;

/** The location `step` places along from this one, going round. */
export function nextLocation(from: VenueId, step: 1 | -1): VenueId {
  const n = VENUE_CHOICES.length;
  const i = VENUE_CHOICES.findIndex((v) => v.value === from);
  return VENUE_CHOICES[(i + step + n) % n]!.value;
}
