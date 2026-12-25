import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const at = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: at('.'),
  plugins: [react(), tailwindcss()],
  base: './',
  publicDir: at('../public'),
  resolve: { alias: { '@app': at('../src') }, dedupe: ['react', 'react-dom'] },
  build: { outDir: at('./dist'), emptyOutDir: true },
});
