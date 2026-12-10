import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Statik çıktı (dist/): herhangi bir statik barındırmada veya nginx'te ücretsiz/ucuz sunulur.
export default defineConfig({
  plugins: [react()],
  build: { target: 'es2022', sourcemap: false },
});
