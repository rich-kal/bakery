/**
 * `npm run api:spec`: zapíše OpenAPI dokument do `libs/api-client/openapi.json`
 * bez spuštěného serveru a bez databáze.
 *
 * Aplikace se sestaví v režimu `preview`: Nest načte moduly a metadata controllerů,
 * ale nevytvoří instance providerů (PrismaService ani logger se nevytvoří, na DB ani
 * síť se nesahá) a neposlouchá na portu.
 */
import 'reflect-metadata';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module.js';
import { API_PREFIX } from '../app.setup.js';
import { serializeOpenApiDocument } from './openapi.js';

const output = fileURLToPath(new URL('../../../../libs/api-client/openapi.json', import.meta.url));

const app = await NestFactory.create(AppModule.forRoot(), { preview: true, logger: false, abortOnError: false });
app.setGlobalPrefix(API_PREFIX);
writeFileSync(output, serializeOpenApiDocument(app));
await app.close();
console.log(`OpenAPI dokument zapsán do ${output}`);
