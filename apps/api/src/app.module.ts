import { DynamicModule, Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import { loadConfig } from './config.js';
import { HealthController } from './health/health.controller.js';
import { loggerParams } from './logger.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({})
export class AppModule {
  /** `logDestination` jen pro testy (zachycení logu). */
  static forRoot(options: { logDestination?: DestinationStream } = {}): DynamicModule {
    const { production } = loadConfig();
    return {
      module: AppModule,
      imports: [LoggerModule.forRoot(loggerParams({ production, destination: options.logDestination })), PrismaModule],
      controllers: [HealthController],
    };
  }
}
