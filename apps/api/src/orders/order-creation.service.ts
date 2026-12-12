import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { type Halere, lineTotal, sumHalere } from '../common/money.js';
import { orderedPieces } from '../common/ordered-pieces.js';
import { type Actor, assertCapacity, type CalendarDate, isDomainError, toDbDate } from '../domain/index.js';
import { Prisma } from '../generated/prisma/client.js';
import type { OrderSource, OrderStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { lockCapacity } from './capacity-lock.js';
import { BAKERY_NOT_CONFIGURED_MESSAGE, OrderError } from './order-error.js';
import { assertDayOrderable, assertProductsAvailable, type NewOrder, prepareOrder } from './order-input.js';
import { OrderSecrets } from './order-secrets.js';
import { OrderingSettings } from './ordering-settings.js';

/** Kdo objednávku zakládá: zákazník z webu, nebo personál (telefon, pult) ve Fázi 4. */
export interface OrderOrigin {
  actor: Actor;
  source: OrderSource;
}

export interface CreatedOrderItem {
  productId: string;
  name: string;
  unit: string;
  quantity: number;
  unitPriceHalere: Halere;
  totalHalere: Halere;
}

export interface CreatedOrder {
  id: string;
  code: string;
  /** Tajný token pro odkaz na zrušení. Vrací se jen tady, při vytvoření. */
  cancelToken: string;
  pickupDate: CalendarDate;
  pickupSlot: string;
  customerName: string;
  status: OrderStatus;
  source: OrderSource;
  items: CreatedOrderItem[];
  totalHalere: Halere;
}

/** Kolikrát zkusit celou transakci znovu při kolizi kódu rezervace (souběžná objednávka na stejný den). */
const MAX_ATTEMPTS = 5;
/** Kolikrát losovat kód, než se vzdáme (26^4 kódů na den, prakticky nenastane). */
const MAX_CODE_DRAWS = 50;

/**
 * Vytvoření objednávky (pravidla 1, 2, 3, 6, 7). Jedna služba pro zákazníka i personál:
 * `origin.actor` rozhoduje o uzávěrce a dnešku, `origin.source` se uloží k objednávce.
 */
@Injectable()
export class OrderCreationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: OrderingSettings,
    private readonly secrets: OrderSecrets,
    private readonly clock: Clock,
  ) {}

  async create(input: NewOrder, origin: OrderOrigin): Promise<CreatedOrder> {
    const order = prepareOrder(input);
    const settings = await this.settings.forDay(order.pickupDate);
    if (!settings) throw new OrderError('BAKERY_NOT_CONFIGURED', BAKERY_NOT_CONFIGURED_MESSAGE);
    assertDayOrderable(order, settings, this.clock.now(), origin.actor);

    for (let attempt = 1; ; attempt++) {
      try {
        return await this.prisma.$transaction((tx) => this.insertWithCapacityCheck(tx, order, origin), {
          // READ COMMITTED je nutné: součet po zámku musí vidět objednávku, která zámek držela předtím.
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 5_000,
          timeout: 10_000,
        });
      } catch (error) {
        // Kolize kódu se souběžnou objednávkou na stejný den (jiné výrobky = jiné zámky).
        // Unikátní porušení shodí celou transakci, proto se opakuje celá, i se zámky a kontrolou.
        if (isUniqueViolation(error) && attempt < MAX_ATTEMPTS) continue;
        throw error;
      }
    }
  }

  private async insertWithCapacityCheck(
    tx: Prisma.TransactionClient,
    order: ReturnType<typeof prepareOrder>,
    origin: OrderOrigin,
  ): Promise<CreatedOrder> {
    const productIds = order.items.map((item) => item.productId);
    const pickupDate = toDbDate(order.pickupDate);

    // 1) Zámky (den, výrobek) v seřazeném pořadí, drží do konce transakce.
    await lockCapacity(tx, order.pickupDate, productIds);

    // 2) Výrobky až po zámku: limit a cena platí v okamžiku zápisu.
    const products = await tx.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, unit: true, priceHalere: true, dailyLimit: true, active: true, bakeDays: true },
    });
    const byId = assertProductsAvailable(productIds, products, order.pickupDate);

    // 3) Součet NEW + PICKED_UP a kontrola limitu.
    const ordered = await orderedPieces(tx, order.pickupDate, productIds);
    for (const item of order.items) {
      const product = byId.get(item.productId)!;
      try {
        assertCapacity(product.dailyLimit, ordered.get(item.productId) ?? 0, item.quantity);
      } catch (error) {
        if (isDomainError(error) && error.code === 'CAPACITY_EXCEEDED') {
          throw new OrderError('CAPACITY_EXCEEDED', `${product.name}: zbývá jen ${error.details?.['remaining']} ks.`, {
            productId: product.id,
            productName: product.name,
            remaining: error.details?.['remaining'],
            requested: item.quantity,
          });
        }
        throw error;
      }
    }

    // 4) Zápis. Kód rezervace unikátní v rámci dne: vyhneme se známým kódům, zbytek hlídá @@unique.
    const usedCodes = new Set(
      (await tx.order.findMany({ where: { pickupDate }, select: { code: true } })).map((o) => o.code),
    );
    const code = this.drawCode(usedCodes);
    const items = order.items.map((item) => {
      const product = byId.get(item.productId)!;
      return {
        productId: product.id,
        name: product.name,
        unit: product.unit,
        quantity: item.quantity,
        unitPriceHalere: product.priceHalere,
        totalHalere: lineTotal(product.priceHalere, item.quantity),
      };
    });

    const created = await tx.order.create({
      data: {
        code,
        pickupDate,
        pickupSlot: order.pickupSlot,
        customerName: order.customerName,
        phone: order.phone,
        email: order.email,
        note: order.note,
        source: origin.source,
        cancelToken: this.secrets.cancelToken(),
        // Čas vytvoření z Clock (ne DB `now()`): „po uzávěrce“ v plánu výroby se počítá z createdAt
        // a musí sedět s časem, podle kterého se kontrolovala uzávěrka (i s pevným časem v testech).
        createdAt: this.clock.now(),
        items: {
          create: items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity,
            priceHalere: item.unitPriceHalere,
          })),
        },
      },
      select: { id: true, code: true, cancelToken: true, status: true, source: true },
    });

    return {
      ...created,
      pickupDate: order.pickupDate,
      pickupSlot: order.pickupSlot,
      customerName: order.customerName,
      items,
      totalHalere: sumHalere(items.map((item) => item.totalHalere)),
    };
  }

  private drawCode(used: ReadonlySet<string>): string {
    for (let i = 0; i < MAX_CODE_DRAWS; i++) {
      const code = this.secrets.reservationCode();
      if (!used.has(code)) return code;
    }
    throw new Error('Nepodařilo se vylosovat volný kód rezervace.');
  }
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}
