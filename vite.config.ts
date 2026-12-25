import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  base: './',
  build: { target: 'es2022', outDir: 'dist', sourcemap: true, chunkSizeWarningLimit: 1200 },
  server: { port: 5173, watch: { ignored: ['**/tests/.out/**', '**/.claude/**'] } },
});
