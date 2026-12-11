import { DynamicModule, Module } from '@nestjs/common';
import { LoggerModule } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import { BakeryModule } from './bakery/bakery.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ClockModule } from './common/clock.js';
import { loadConfig } from './config.js';
import { HealthController } from './health/health.controller.js';
import { loggerParams } from './logger.js';
import { OrdersModule } from './orders/orders.module.js';
import { PrismaModule } from './prisma/prisma.module.js';

@Module({})
export class AppModule {
  /** `logDestination` jen pro testy (zachycení logu). */
  static forRoot(options: { logDestination?: DestinationStream } = {}): DynamicModule {
    const { production } = loadConfig();
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot(loggerParams({ production, destination: options.logDestination })),
        PrismaModule,
        ClockModule,
        CatalogModule,
        BakeryModule,
        OrdersModule,
      ],
      controllers: [HealthController],
    };
  }
}
