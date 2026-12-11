import { Injectable } from '@nestjs/common';
import { lineTotal, sumHalere } from '../common/money.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { OrderCreatedDto } from './dto/order-created.dto.js';
import type { NewOrder } from './order-input.js';
import { OrderSecrets } from './order-secrets.js';

/**
 * Odpověď pro bota, který vyplnil honeypot: vypadá jako přijatá objednávka (kód, token,
 * shrnutí s cenami), aby bot nepoznal, že ho odhalil, ale nic se neuloží a kapacita se nesníží.
 * Jen čte názvy a ceny výrobků.
 */
@Injectable()
export class HoneypotResponder {
  constructor(
    private readonly prisma: PrismaService,
    private readonly secrets: OrderSecrets,
  ) {}

  async fakeOrder(input: NewOrder): Promise<OrderCreatedDto> {
    const products = await this.prisma.product.findMany({
      where: { id: { in: input.items.map((item) => item.productId) } },
      select: { id: true, name: true, unit: true, priceHalere: true },
    });
    const byId = new Map(products.map((p) => [p.id, p]));
    const items = input.items.flatMap((item) => {
      const product = byId.get(item.productId);
      if (!product) return [];
      return [
        {
          productId: product.id,
          name: product.name,
          unit: product.unit,
          quantity: item.quantity,
          unitPriceHalere: product.priceHalere,
          totalHalere: lineTotal(product.priceHalere, item.quantity),
        },
      ];
    });
    return {
      code: this.secrets.reservationCode(),
      cancelToken: this.secrets.cancelToken(),
      pickupDate: input.pickupDate,
      pickupSlot: input.pickupSlot,
      customerName: input.customerName.trim(),
      status: 'NEW',
      source: 'WEB',
      items,
      totalHalere: sumHalere(items.map((item) => item.totalHalere)),
    };
  }
}
