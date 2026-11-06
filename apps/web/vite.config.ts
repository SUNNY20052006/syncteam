import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins: [react()],
  cacheDir: '../../.cache/vite',
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          canvas: ['konva', 'react-konva'],
          collaboration: ['yjs', 'y-indexeddb'],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${process.env.API_PROXY_PORT ?? 4000}`,
      '/ws': { target: `ws://127.0.0.1:${process.env.SYNC_PROXY_PORT ?? 4001}`, ws: true },
    },
  },
});
