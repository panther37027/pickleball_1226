import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const BASE = 'http://game.test/assets/';
/** What the site answers with: file name (after assets/) to its contents. */
let site: Map<string, () => string | Uint8Array<ArrayBuffer>>;

beforeEach(() => {
  vi.resetModules(); // the loader only ever loads once
  site = new Map();
  vi.stubGlobal('fetch', (req: string | Request) => {
    const url = typeof req === 'string' ? req : req.url;
    if (url.startsWith('blob:')) return Promise.resolve(new Response('a picture'));
    const name = url.replace(BASE, '');
    const body = site.get(name)?.();
    return Promise.resolve(new Response(body ?? 'not here', { status: body ? 200 : 404 }));
  });
  vi.stubGlobal('ProgressEvent', Event); // three's loader reports progress with these
  // The pictures inside a model: any will do.
  vi.stubGlobal('self', globalThis);
  vi.stubGlobal('createImageBitmap', () => Promise.resolve({ width: 1, height: 1 }));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const load = async () => (await import('../../src/render/assets')).loadAssets(BASE);
const HAIR = 'players/hair.glb';
const manifest = (extra: object) =>
  JSON.stringify({
    players: false,
    hair: ['x'],
    nature: false,
    paddle: [],
    paddleSoft: null,
    ...extra,
  });
const hair = () => new Uint8Array(readFileSync(`public/assets/${HAIR}`));

describe('loading the models', () => {
  it('AST-02 with no manifest, or a broken one, the game goes on with its built-in shapes', async () => {
    expect(await load()).toBeNull();
    vi.resetModules();
    site.set('manifest.json', () => '<html>');
    expect(await load()).toBeNull();
  });

  it('AST-03 a file that is missing or broken only leaves out what was in it', async () => {
    site.set('manifest.json', () => manifest({ players: true, nature: true }));
    site.set('nature/beach.glb', () => 'not a model');
    site.set(HAIR, hair);
    const a = (await load())!;
    expect(a.bodies).toBeNull();
    expect(a.nature.size).toBe(0);
    expect(a.hair.size).toBeGreaterThan(3);
  });

  it('AST-04 the preview page’s wrapped models load the same as the real ones, and only once', async () => {
    site.set('manifest.json', () => manifest({}));
    site.set(HAIR, hair);
    const plain = (await load())!;
    expect(plain.hair.size).toBeGreaterThan(3);
    vi.resetModules();
    site = new Map([
      ['manifest.json', () => manifest({ modelSuffix: '.json' })],
      [
        `${HAIR}.json`,
        () => JSON.stringify({ glb: readFileSync(`public/assets/${HAIR}`).toString('base64') }),
      ],
    ]);
    const wrapped = (await load())!;
    expect([...wrapped.hair.keys()]).toEqual([...plain.hair.keys()]);
    site.clear();
    expect(await load()).toBe(wrapped);
  });
});
