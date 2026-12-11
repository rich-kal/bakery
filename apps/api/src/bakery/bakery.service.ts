import { Injectable } from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { parsePickupSlots } from '../domain/index.js';
import { BAKERY_NOT_CONFIGURED_MESSAGE, OrderError } from '../orders/order-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { BakeryInfoDto } from './bakery.dto.js';

@Injectable()
export class BakeryService {
  constructor(
    private readonly prisma: PrismaService,
    @InjectPinoLogger(BakeryService.name) private readonly logger: PinoLogger,
  ) {}

  /** Kontakt, výdejní okna a pravidla objednávání z `Settings`. Bez nastavení → 503. */
  async info(): Promise<BakeryInfoDto> {
    const settings = await this.prisma.settings.findUnique({
      where: { id: 1 },
      // Jen veřejná pole: co se nenačte, nemůže omylem uniknout do odpovědi.
      select: {
        bakeryName: true,
        phone: true,
        address: true,
        pickupSlots: true,
        cutoffTime: true,
        daysAhead: true,
        closingTime: true,
      },
    });
    if (!settings) throw new OrderError('BAKERY_NOT_CONFIGURED', BAKERY_NOT_CONFIGURED_MESSAGE);

    const { slots, invalid } = parsePickupSlots(settings.pickupSlots);
    if (invalid.length > 0) {
      this.logger.warn({ invalid }, 'Nastavení obsahuje neplatná výdejní okna, zákazníkům se nezobrazí');
    }
    return {
      name: settings.bakeryName,
      phone: settings.phone,
      address: settings.address,
      pickupSlots: slots,
      cutoffTime: settings.cutoffTime,
      daysAhead: settings.daysAhead,
      closingTime: settings.closingTime,
    };
  }
}
