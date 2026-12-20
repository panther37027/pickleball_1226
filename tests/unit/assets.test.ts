import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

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
      ...(m.players
        ? ['male_light', 'male_dark', 'female_light', 'female_dark'].map((f) => `players/${f}.webp`)
        : []),
      ...(m.nature ? ['nature/beach.glb'] : []),
      ...m.paddle.map((f) => `sfx/${f}`),
      ...(m.paddleSoft ? [`sfx/${m.paddleSoft}`] : []),
    ];
    for (const f of need) expect(fs.existsSync(path.join(dir, f)), f).toBe(true);
    const total = files(dir).reduce((a, f) => a + fs.statSync(path.join(ROOT, f)).size, 0);
    expect(total).toBeLessThan(3 * 1024 * 1024);
  });
});
