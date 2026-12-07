import { fileURLToPath } from 'node:url';

export default {
  base: './',
  root: 'app',
  publicDir: false,
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    rollupOptions: {
      input: {
        studio: fileURLToPath(new URL('./app/index.html',import.meta.url)),
        musicogramma: fileURLToPath(new URL('./app/musicogramma.html',import.meta.url)),
      },
    },
  },
};
