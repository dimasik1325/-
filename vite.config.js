import { defineConfig } from 'vite';
export default defineConfig({
  server: { host: '0.0.0.0', allowedHosts: ['.e2b.app', 'localhost'] },
  preview: { host: '0.0.0.0', allowedHosts: ['.e2b.app', 'localhost'] },
  build: { rollupOptions: { output: { manualChunks: { three: ['three'] } } } }
});
