import { defineConfig } from 'vite';
// GitHub Pages serves the site at /tabi-walk/.
export default defineConfig({
  base: process.env.BASE ?? '/tabi-walk/',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500, assetsInlineLimit: 0 },
  server: { host: true },
});
