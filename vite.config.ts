/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs';
import { type Plugin, defineConfig } from 'vite';
import { LOCATION_LINKS } from './src/ui/location';

/**
 * A page for each location link (/gym, /wailupe…): copies of index.html, since GitHub Pages only
 * serves files that exist. Not for relative builds (the preview, itch.io), whose links would break
 * one folder down; there, use ?location=gym.
 */
function locationPages(): Plugin {
  let base = '/';
  return {
    name: 'location-pages',
    apply: 'build',
    enforce: 'post',
    configResolved: (c) => {
      base = c.base;
    },
    generateBundle(_, bundle) {
      const index = bundle['index.html'];
      if (!base.startsWith('/') || index?.type !== 'asset') return;
      for (const name of Object.keys(LOCATION_LINKS))
        this.emitFile({ type: 'asset', fileName: `${name}/index.html`, source: index.source });
    },
  };
}

const { version } = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8'),
) as {
  version: string;
};

// GitHub Pages serves the site from /pickleball_1226/ (build and preview); the dev server uses /.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/pickleball_1226/' : '/',
  define: { __APP_VERSION__: JSON.stringify(version) }, // shown on the Credits screen
  plugins: [locationPages()],
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1000 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000, // whole-game tests can pass 5 s on a busy laptop
    // Unit tests only: main.ts, the menus and the drawing itself are covered by the browser tests.
    coverage: { include: ['src/**/*.ts'], reporter: ['text', 'html'] },
  },
}));
