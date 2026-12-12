// Proxy Angular dev serveru pro e2e: `/api` na testovací API (port z playwright.config.ts).
// Vývojový `apps/web/proxy.conf.json` míří na 3200, e2e běží na vlastních portech vedle vývoje.
export default {
  '/api': {
    target: `http://127.0.0.1:${process.env.E2E_API_PORT ?? '3239'}`,
    secure: false,
    changeOrigin: false,
    logLevel: 'warn',
  },
};
