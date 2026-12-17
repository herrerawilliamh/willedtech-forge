import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** App (origen APP): interfaz React. En dev, /api se proxifica al servidor Fastify. */
export default defineConfig({
  root: 'src/web',
  base: '/',
  plugins: [react()],
  build: { outDir: '../../dist/web', emptyOutDir: true, sourcemap: false, target: 'es2023' },
  server: { host: '0.0.0.0', port: 5173, proxy: { '/api': 'http://localhost:8080' } },
});
