import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The production server (server/index.js) serves dist/ and the JSON API from
// the same origin, so no base path or proxy is needed in production.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:3000'
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false
  }
});
