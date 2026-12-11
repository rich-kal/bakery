import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // SWC kvůli `emitDecoratorMetadata`, bez něj NestJS DI v testech nefunguje (esbuild metadata negeneruje).
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    environment: 'node',
    env: { TZ: 'Europe/Prague' },
    // Integrační testy sdílejí jednu databázi (singleton Settings, výrobky, objednávky):
    // soubory běží po sobě, aby si navzájem neměnily data uprostřed testu.
    fileParallelism: false,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/generated/**'],
      reporter: [['text', { skipFull: false }], 'text-summary'],
      // Doménová pravidla (CLAUDE.md, sekce 4) musí být pokrytá testy téměř celá.
      thresholds: { 'src/domain/**': { lines: 95 } },
    },
  },
});
