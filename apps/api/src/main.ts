import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Lokálně čteme kořenový `.env`; proměnné už nastavené v prostředí mají přednost.
const rootEnv = fileURLToPath(new URL('../../../.env', import.meta.url));
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);
// Doména počítá v Europe/Prague (CLAUDE.md, pravidlo 7); bez TZ v prostředí ji nastavíme sami.
process.env['TZ'] ||= 'Europe/Prague';

const { bootstrap } = await import('./bootstrap.js');
await bootstrap();
