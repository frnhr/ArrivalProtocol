import { defineConfig } from 'vite';

export default defineConfig({
  root: import.meta.dirname,
  base: './',
  build: { target: 'es2022', outDir: '../dist/two', emptyOutDir: true, sourcemap: false, chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  server: { port: 5174 },
});
