import { defineConfig } from 'vite';

// Relative paths, so the same build works at any address (including /play/space-colony/).
export default defineConfig({
  base: './',
  server: { host: '127.0.0.1', port: 5971, strictPort: true },
});
