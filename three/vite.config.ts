import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  build: { target: 'es2022', outDir: '../dist/three', emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  server: { port: 5175, ...(process.env.STILL ? { hmr: false, watch: null } : {}) }, // STILL=1: no reloads while a script plays
});
