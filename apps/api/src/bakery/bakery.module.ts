import { Module } from '@nestjs/common';
import { BakeryController } from './bakery.controller.js';
import { BakeryService } from './bakery.service.js';

/** Veřejné informace o pekárně (`/api/public/bakery`): kontakt a výdejní okna pro formulář. */
@Module({
  controllers: [BakeryController],
  providers: [BakeryService],
})
export class BakeryModule {}
