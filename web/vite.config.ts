import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Fonts stay files: the security policy refuses a font inside a style sheet, and Vite would put the smallest ones there.
  build: { assetsInlineLimit: (file) => (/\.(woff2?|ttf)$/.test(file) ? false : undefined) },
  server: { proxy: { '/api': 'http://localhost:3109', '/media': 'http://localhost:3109', '/ws': { target: 'ws://localhost:3109', ws: true } } },
});
