import { Module } from '@nestjs/common';
import { PickupController } from './pickup.controller.js';
import { PickupService } from './pickup.service.js';

/** Výdej u pultu (`/api/pickup`): dnešní objednávky, vyzvednutí, oprava omylu. Jen OWNER a STAFF. */
@Module({
  controllers: [PickupController],
  // PrismaService a Clock z globálních modulů.
  providers: [PickupService],
})
export class PickupModule {}
