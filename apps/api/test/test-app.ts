import 'reflect-metadata';
import { Writable } from 'node:stream';
import type { INestApplication, Type } from '@nestjs/common';
import { Test, type TestingModuleBuilder } from '@nestjs/testing';
import { Logger } from 'nestjs-pino';
import { AppModule } from '../src/app.module.js';
import { APP_OPTIONS, configureApp } from '../src/app.setup.js';
import { Clock } from '../src/common/clock.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

export const ALLOWED_ORIGIN = 'https://pekarna.berich.cz';

export interface TestApp {
  app: INestApplication;
  /** Řádky logu (JSON) zapsané během testu. */
  logs: Record<string, unknown>[];
}

/**
 * Sestaví aplikaci stejně jako main.ts (configureApp), jen s logem do paměti.
 * `prisma` nahradí PrismaService (např. simulace výpadku DB); bez něj se použije skutečná.
 * `clock` nahradí systémový čas (např. `FixedClock`), aby šlo testovat uzávěrku a „zítra“.
 * `override` může nahradit další providery (např. nastavení pekárny).
 * `corsOrigins` nahradí výchozí `[ALLOWED_ORIGIN]` (např. prázdný seznam jako v produkci bez CORS).
 */
export async function createTestApp(
  options: {
    prisma?: Partial<PrismaService>;
    clock?: Clock;
    controllers?: Type[];
    corsOrigins?: string[];
    override?: (builder: TestingModuleBuilder) => TestingModuleBuilder;
  } = {},
): Promise<TestApp> {
  const logs: Record<string, unknown>[] = [];
  const logDestination = new Writable({
    write(chunk: Buffer, _encoding, callback) {
      for (const line of chunk.toString().split('\n').filter(Boolean)) logs.push(JSON.parse(line));
      callback();
    },
  });

  let builder = Test.createTestingModule({
    imports: [AppModule.forRoot({ logDestination })],
    controllers: options.controllers ?? [],
  });
  if (options.prisma) builder = builder.overrideProvider(PrismaService).useValue(options.prisma);
  if (options.clock) builder = builder.overrideProvider(Clock).useValue(options.clock);
  if (options.override) builder = options.override(builder);
  const moduleRef = await builder.compile();

  const app = moduleRef.createNestApplication({ ...APP_OPTIONS, bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app, { corsOrigins: options.corsOrigins ?? [ALLOWED_ORIGIN] });
  await app.init();
  return { app, logs };
}
