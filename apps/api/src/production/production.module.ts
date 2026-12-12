import { Module } from '@nestjs/common';
import { ProductionController } from './production.controller.js';
import { ProductionService } from './production.service.js';

/** Plán výroby a historie (`/api/production`, `/api/production/history`). */
@Module({
  controllers: [ProductionController],
  // Clock dodává globální ClockModule.
  providers: [ProductionService],
})
export class ProductionModule {}
