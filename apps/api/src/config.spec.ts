import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

describe('loadConfig', () => {
  it('výchozí adresa je 127.0.0.1:3200 a CORS vypnutý', () => {
    const config = loadConfig({});

    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(3200);
    expect(config.corsOrigins).toEqual([]);
    expect(config.production).toBe(false);
  });

  it('čte HOST, PORT, NODE_ENV a seznam CORS_ORIGINS oddělený čárkami', () => {
    const config = loadConfig({
      HOST: '0.0.0.0',
      PORT: '8080',
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://pekarna.berich.cz, http://localhost:4200 ,',
    });

    expect(config).toMatchObject({
      host: '0.0.0.0',
      port: 8080,
      production: true,
      corsOrigins: ['https://pekarna.berich.cz', 'http://localhost:4200'],
    });
  });

  it('odmítne neplatný PORT', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/PORT/);
  });
});
