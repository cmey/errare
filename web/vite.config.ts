import { defineConfig } from 'vite';

export default defineConfig({
  // Relative URLs, so the build works from any folder (GitHub Pages included).
  base: './',
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
});
