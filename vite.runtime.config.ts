import { defineConfig } from 'vite';

/** Runtime de render (origen RUN, /runtime/): iframe sandbox sin allow-same-origin. */
export default defineConfig({
  root: 'src/runtime',
  base: '/runtime/',
  build: { outDir: '../../dist/runtime', emptyOutDir: true, sourcemap: false, target: 'es2023', modulePreload: { polyfill: false } },
  server: { host: '0.0.0.0', port: 5174 },
});
