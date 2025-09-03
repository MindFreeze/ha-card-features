import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    lib: {
      entry: 'src/index.ts',
      name: 'Papaya',
      formats: ['iife'],
      fileName: 'papaya',
    },
    outDir: 'dist',
    rollupOptions: {
      output: {
        entryFileNames: 'papaya.js',
      }
    }
  }
});
