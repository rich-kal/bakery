import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';
import { loadConfig } from './config.js';

export async function bootstrap(): Promise<void> {
  const config = loadConfig();
  const app = await NestFactory.create(AppModule.forRoot(), { bufferLogs: true });
  app.useLogger(app.get(Logger));
  configureApp(app, config);
  // SIGTERM/SIGINT (pm2, Ctrl+C): zavře HTTP server i spojení do DB.
  app.enableShutdownHooks();
  await app.listen(config.port, config.host);
  app.get(Logger).log(`API běží na http://${config.host}:${config.port}/api (TZ=${process.env['TZ']})`);
}
