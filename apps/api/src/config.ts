export interface AppConfig {
  host: string;
  port: number;
  production: boolean;
  /** Originy povolené pro CORS. Prázdný seznam = CORS vypnutý (jen stejný origin). */
  corsOrigins: string[];
  databaseUrl: string;
}

/** Načte konfiguraci API z proměnných prostředí (lokálně z kořenového `.env`, viz main.ts). */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const port = Number(env['PORT'] ?? 3200);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Neplatný PORT: ${env['PORT']}`);
  }
  return {
    host: env['HOST'] || '127.0.0.1',
    port,
    production: env['NODE_ENV'] === 'production',
    corsOrigins: (env['CORS_ORIGINS'] ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean),
    databaseUrl: env['DATABASE_URL'] ?? '',
  };
}
