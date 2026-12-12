// pm2: proces API pekárny na serveru. Spouští ho scripts/deploy.sh
// (`pm2 startOrReload ecosystem.config.cjs --update-env`), postup v docs/ops/nasazeni.md.
//
// - Jeden proces (fork, bez clusteru): rate limit (@nestjs/throttler) drží počty v paměti procesu.
// - `node --env-file=.env`: tajemství jen v `.env` na serveru. Proměnné z `env` níže mají přednost
//   před `.env` (Node je ze souboru nepřepíše), takže NODE_ENV, HOST a PORT nejde omylem změnit:
//   bez NODE_ENV=production by API zaplo čitelné logy a vypnulo příznak Secure u cookie.
// - Interpret: přesně ten `node`, jehož verzi zkontroloval deploy skript (PEKARNA_NODE_BIN),
//   ne Node, na kterém náhodou běží démon pm2 (sdílený s dalšími aplikacemi na serveru).

// Bez PEKARNA_NODE_BIN by pm2 tiše použilo Node svého démona (jiná, možná starší verze).
if (!process.env.PEKARNA_NODE_BIN) {
  throw new Error('Chybí PEKARNA_NODE_BIN. API spouštěj přes scripts/deploy.sh (docs/ops/nasazeni.md).');
}

module.exports = {
  apps: [
    {
      name: 'pekarna-api',
      cwd: __dirname,
      script: 'apps/api/dist/main.js',
      interpreter: process.env.PEKARNA_NODE_BIN,
      node_args: `--env-file=${__dirname}/.env`,
      exec_mode: 'fork',
      instances: 1,
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: '3200',
        TZ: 'Europe/Prague',
      },
      // Malá aplikace: běžně do ~150 MB; nad limitem pm2 proces restartuje (únik paměti).
      max_memory_restart: '300M',
      // Čas na doběhnutí požadavků a zavření spojení do DB po SIGTERM (enableShutdownHooks).
      kill_timeout: 10000,
      // Když API padá hned po startu (např. chybná `.env`), nezacyklit se donekonečna.
      min_uptime: '10s',
      max_restarts: 10,
      exp_backoff_restart_delay: 200,
    },
  ],
};
