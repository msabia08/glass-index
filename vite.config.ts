import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Static export, relative base so the built site runs from any path or local
// server (spec §9.1, §13.2 Tier 0). No SSR, no serverless functions.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    target: 'es2020',
    outDir: 'dist',
    assetsInlineLimit: 8192,
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
