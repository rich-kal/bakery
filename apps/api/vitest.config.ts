import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // SWC kvůli `emitDecoratorMetadata`, bez něj NestJS DI v testech nefunguje (esbuild metadata negeneruje).
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['src/**/*.spec.ts', 'test/**/*.spec.ts'],
    environment: 'node',
    env: { TZ: 'Europe/Prague' },
  },
});
