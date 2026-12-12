import { DynamicModule, Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import { AuthModule } from './auth/auth.module.js';
import { BakeryModule } from './bakery/bakery.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ClockModule } from './common/clock.js';
import { loadTestClockStart, TestClockModule } from './common/test-clock.js';
import { loadConfig } from './config.js';
import { HealthController } from './health/health.controller.js';
import { loggerParams } from './logger.js';
import { OrdersModule } from './orders/orders.module.js';
import { PickupModule } from './pickup/pickup.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { ProductionModule } from './production/production.module.js';

@Module({})
export class AppModule {
  /** `logDestination` jen pro testy (zachycení logu). */
  static forRoot(options: { logDestination?: DestinationStream } = {}): DynamicModule {
    const { production } = loadConfig();
    // Jen e2e (`TEST_CLOCK_NOW` + `NODE_ENV=test`), jinak systémový čas; v produkci s proměnnou API nenastartuje.
    const testClockStart = loadTestClockStart();
    return {
      module: AppModule,
      imports: [
        LoggerModule.forRoot(loggerParams({ production, destination: options.logDestination })),
        // Rate limiting: paměťové úložiště stačí (API běží jako jeden pm2 proces). Guard není
        // globální: limit platí jen na endpointech s `@UseGuards(ThrottlerGuard)` + `@Throttle`
        // (vytvoření objednávky, login) a každý endpoint má vlastní čítač na IP.
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 5 }]),
        PrismaModule,
        testClockStart ? TestClockModule.forRoot(testClockStart) : ClockModule,
        AuthModule,
        CatalogModule,
        BakeryModule,
        OrdersModule,
        PickupModule,
        ProductionModule,
      ],
      controllers: [HealthController],
    };
  }
}
