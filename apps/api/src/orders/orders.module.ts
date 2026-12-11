import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { HoneypotResponder } from './honeypot.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderSecrets } from './order-secrets.js';
import { OrderingSettings } from './ordering-settings.js';
import { PublicOrdersController } from './public-orders.controller.js';

/**
 * Objednávky. Zatím veřejné vytvoření (2.5); `OrderCreationService` je exportovaná pro
 * objednávky personálu (Fáze 4: `actor: 'staff'`, zdroj PHONE/COUNTER).
 *
 * Throttler: paměťové úložiště stačí (API běží jako jeden pm2 proces). Limity se nastavují
 * dekorátorem `@Throttle` na endpointu, guard je jen tam, ne globálně.
 */
@Module({
  imports: [ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 5 }])],
  controllers: [PublicOrdersController],
  // Clock dodává globální ClockModule.
  providers: [OrderCreationService, OrderingSettings, OrderSecrets, HoneypotResponder],
  exports: [OrderCreationService],
})
export class OrdersModule {}
