import { Module } from '@nestjs/common';
import { HoneypotResponder } from './honeypot.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderSecrets } from './order-secrets.js';
import { OrderingSettings } from './ordering-settings.js';
import { PublicOrdersController } from './public-orders.controller.js';

/**
 * Objednávky. Zatím veřejné vytvoření (2.5); `OrderCreationService` je exportovaná pro
 * objednávky personálu (Fáze 4: `actor: 'staff'`, zdroj PHONE/COUNTER).
 *
 * Throttler (`ThrottlerModule`) je v `AppModule`; limit objednávek nastavuje `@Throttle` na endpointu.
 */
@Module({
  controllers: [PublicOrdersController],
  // Clock dodává globální ClockModule.
  providers: [OrderCreationService, OrderingSettings, OrderSecrets, HoneypotResponder],
  exports: [OrderCreationService],
})
export class OrdersModule {}
