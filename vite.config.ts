/// <reference types="vitest/config" />
import { defineConfig } from 'vite';

// GitHub Pages serves the site from /pickleball_1226/ (build and preview); the dev server uses /.
export default defineConfig(({ command, isPreview }) => ({
  base: command === 'build' || isPreview ? '/pickleball_1226/' : '/',
  build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1000 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000, // whole-game tests can pass 5 s on a busy laptop
  },
}));
