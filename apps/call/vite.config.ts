import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Görüşme sayfası: panelden ayrı küçük statik paket (ör. Cloudflare Pages'te ücretsiz).
// Kamera yalnız güvenli adreste (https ya da localhost) açılır.
export default defineConfig({
  plugins: [react()],
  build: { target: 'es2022', sourcemap: false },
});
