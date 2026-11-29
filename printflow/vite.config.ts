import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  server: { port: 5173, host: true },
  build: {
    chunkSizeWarningLimit: 1200,
    // Modo "html": um único bundle (depois embutido no HTML por scripts/inline-html.mjs)
    outDir: mode === 'html' ? 'dist-html/build' : 'dist',
    assetsInlineLimit: mode === 'html' ? 100_000_000 : 4096,
    cssCodeSplit: mode !== 'html',
    modulePreload: mode === 'html' ? false : undefined,
    rollupOptions: {
      output:
        mode === 'html'
          ? { inlineDynamicImports: true }
          : {
              manualChunks: {
                react: ['react', 'react-dom', 'react-router-dom'],
                charts: ['recharts'],
              },
            },
    },
  },
}));
