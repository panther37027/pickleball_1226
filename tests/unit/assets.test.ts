import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { CREDITS, LICENCE_URLS, MADE_BY } from '../../src/ui/credits';

const ROOT = path.resolve(__dirname, '../..');
const PUBLIC = path.join(ROOT, 'public');

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    return e.isDirectory() ? files(p) : [path.relative(ROOT, p).replaceAll('\\', '/')];
  });
}

describe('assets', () => {
  it('VEN-04 every file in public/ has an ASSETS.md row (a row may cover a folder with *)', () => {
    const md = fs.readFileSync(path.join(ROOT, 'ASSETS.md'), 'utf8');
    const patterns = [...md.matchAll(/^\|\s*(public\/[^\s|]+)\s*\|/gm)].map(
      (m) =>
        new RegExp(
          `^${m[1]!
            .replaceAll('\\', '')
            .replace(/[.+?^${}()[\]\\]/g, '\\$&')
            .replace(/\*/g, '[^/]+')}$`,
        ),
    );
    const missing = files(PUBLIC).filter((f) => !patterns.some((p) => p.test(f)));
    expect(missing).toEqual([]);
  });

  it('CRD-02 the version shown in Credits matches the newest one in the changelog and the README', () => {
    const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
      version: string;
    };
    expect(
      /^## v([\d.]+)/m.exec(fs.readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf8'))?.[1],
    ).toBe(version);
    expect(
      /\*\*v([\d.]+)\*\*/.exec(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'))?.[1],
    ).toBe(version);
  });

  it('CRD-01 everyone in ASSETS.md is on the Credits screen, with the licence and a link for CC BY', () => {
    expect(MADE_BY).toBe('Claude and Dan');
    const md = fs.readFileSync(path.join(ROOT, 'ASSETS.md'), 'utf8');
    const rows = [
      ...md.matchAll(/^\|\s*((?:public|src)\/[^|]+)\|([^|]+)\|([^|]+)\|([^|]+)\|/gm),
    ].map((m) => m.slice(1).map((c) => c.trim()));
    expect(rows.length).toBeGreaterThan(5);
    for (const [file, source, author, licence] of rows) {
      if (author === '—') continue;
      const credit = CREDITS.find((c) => c.who === author);
      expect(credit, `${author} (${file})`).toBeDefined();
      if (!licence!.startsWith('CC BY')) continue;
      const by = CREDITS.find((c) => c.who === author && c.licence === licence)!;
      expect(source).toContain(by.url);
      expect(LICENCE_URLS[licence!]).toMatch(/^https:/);
      expect(by.note).toBeTruthy(); // CC BY asks you to say what was changed
    }
  });

  it('AST-01 the asset manifest only names files that exist, and assets stay under 3 MB', () => {
    const dir = path.join(PUBLIC, 'assets');
    const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8')) as {
      players: boolean;
      nature: boolean;
      paddle: string[];
      paddleSoft: string | null;
    };
    const need = [
      ...(m.players
        ? ['male', 'male_lod', 'female', 'female_lod', 'anims'].map((f) => `players/${f}.glb`)
        : []),
      ...(m.players ? ['male_light', 'female_light'].map((f) => `players/${f}.webp`) : []),
      ...(m.nature ? ['nature/beach.glb'] : []),
      ...m.paddle.map((f) => `sfx/${f}`),
      ...(m.paddleSoft ? [`sfx/${m.paddleSoft}`] : []),
    ];
    for (const f of need) expect(fs.existsSync(path.join(dir, f)), f).toBe(true);
    const total = files(dir).reduce((a, f) => a + fs.statSync(path.join(ROOT, f)).size, 0);
    expect(total).toBeLessThan(3 * 1024 * 1024);
  });
});
