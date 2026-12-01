import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  resolve: {
    alias: {
      // Exclude Matter physics cleanly by using Phaser's lighter Arcade-only build
      phaser: 'phaser/dist/phaser-arcade-physics.min.js'
    }
  },
  optimizeDeps: {
    include: ['phaser']
  },
  build: {
    target: 'es2020',
    minify: 'esbuild',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/phaser') || id.includes('node_modules\\phaser')) {
            return 'phaser';
          }
        }
      }
    }
  },
  server: {
    port: 5173,
    open: false
  }
});

