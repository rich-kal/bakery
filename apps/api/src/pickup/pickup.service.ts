import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import { lineTotal, sumHalere } from '../common/money.js';
import { formatPhone } from '../common/phone.js';
import {
  type CalendarDate,
  fromDbDate,
  type OrderStatus,
  parseCalendarDate,
  pragueDate,
  toDbDate,
  transition,
  undoPickup,
} from '../domain/index.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { PickupError } from './pickup-error.js';
import { matchesPickupQuery, parsePickupQuery } from './pickup-search.js';
import type { PickupListDto, PickupOrderDto } from './pickup.dto.js';

/** Stavy, které výdej ukazuje: zrušené objednávky se nevydávají. */
export const PICKUP_LIST_STATUSES: readonly OrderStatus[] = ['NEW', 'PICKED_UP', 'NO_SHOW'];

const ORDER_SELECT = {
  id: true,
  code: true,
  customerName: true,
  phone: true,
  pickupDate: true,
  pickupSlot: true,
  status: true,
  source: true,
  pickedUpAt: true,
  items: {
    select: {
      quantity: true,
      priceHalere: true,
      product: { select: { name: true, unit: true, sortOrder: true } },
    },
  },
} as const satisfies Prisma.OrderSelect;

type PickupRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

const czCollator = new Intl.Collator('cs', { sensitivity: 'base' });

/** Pořadí u pultu: výdejní okno (`06:30-09:00` se řadí jako text správně), pak jméno česky. */
export function comparePickupOrders(
  a: Pick<PickupRow, 'pickupSlot' | 'customerName' | 'code'>,
  b: Pick<PickupRow, 'pickupSlot' | 'customerName' | 'code'>,
): number {
  return (
    a.pickupSlot.localeCompare(b.pickupSlot) ||
    czCollator.compare(a.customerName, b.customerName) ||
    a.code.localeCompare(b.code)
  );
}

function toDto(row: PickupRow): PickupOrderDto {
  const items = [...row.items].sort(
    (a, b) => a.product.sortOrder - b.product.sortOrder || czCollator.compare(a.product.name, b.product.name),
  );
  return {
    id: row.id,
    code: row.code,
    customerName: row.customerName,
    phone: formatPhone(row.phone),
    pickupDate: fromDbDate(row.pickupDate),
    pickupSlot: row.pickupSlot,
    items: items.map((item) => ({ name: item.product.name, unit: item.product.unit, quantity: item.quantity })),
    totalHalere: sumHalere(items.map((item) => lineTotal(item.priceHalere, item.quantity))),
    status: row.status,
    source: row.source,
    pickedUpAt: row.pickedUpAt?.toISOString() ?? null,
  };
}

/**
 * Výdej u pultu: seznam objednávek dne, vyzvednutí a oprava omylu.
 * Změny stavu jsou podmíněné `UPDATE … WHERE status = <očekávaný>`, takže dvě souběžná
 * klepnutí (dva tablety) nepřepíšou stav, který mezitím změnil někdo jiný.
 */
@Injectable()
export class PickupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  async list(date: string | undefined, q: string | undefined): Promise<PickupListDto> {
    const day: CalendarDate = date === undefined ? pragueDate(this.clock.now()) : parseCalendarDate(date);
    // Dotaz přes index (pickupDate, status); hledání nad objednávkami dne v aplikaci (pickup-search.ts).
    const rows = await this.prisma.order.findMany({
      where: { pickupDate: toDbDate(day), status: { in: [...PICKUP_LIST_STATUSES] } },
      select: ORDER_SELECT,
    });
    const query = parsePickupQuery(q);
    const orders = (query ? rows.filter((row) => matchesPickupQuery(row, query)) : rows)
      .sort(comparePickupOrders)
      .map(toDto);
    return { date: day, orders };
  }

  /** `NEW → PICKED_UP`. Už vyzvednutou vrátí beze změny (dvojí klepnutí, druhý tablet). */
  async markPickedUp(id: string): Promise<PickupOrderDto> {
    const order = await this.find(id);
    if (order.status === 'PICKED_UP') return toDto(order);
    transition(order.status, 'PICKED_UP'); // NO_SHOW, CANCELLED → 409
    const { count } = await this.prisma.order.updateMany({
      where: { id, status: 'NEW' },
      data: { status: 'PICKED_UP', pickedUpAt: this.clock.now() },
    });
    const current = await this.find(id);
    if (count === 0 && current.status !== 'PICKED_UP') transition(current.status, 'PICKED_UP');
    return toDto(current);
  }

  /**
   * Oprava omylu: `PICKED_UP → NEW`, jen týž den (`undoPickup`). Objednávka už v `NEW` se vrátí
   * beze změny (dvojí klepnutí na „Vrátit“).
   */
  async undoPickedUp(id: string): Promise<PickupOrderDto> {
    const order = await this.find(id);
    if (order.status === 'NEW') return toDto(order);
    undoPickup(order.status, order.pickedUpAt, this.clock.now());
    const { count } = await this.prisma.order.updateMany({
      where: { id, status: 'PICKED_UP' },
      data: { status: 'NEW', pickedUpAt: null },
    });
    const current = await this.find(id);
    if (count === 0 && current.status !== 'NEW') undoPickup(current.status, current.pickedUpAt, this.clock.now());
    return toDto(current);
  }

  private async find(id: string): Promise<PickupRow> {
    const order = await this.prisma.order.findUnique({ where: { id }, select: ORDER_SELECT });
    if (!order) throw new PickupError('ORDER_NOT_FOUND', 'Objednávka neexistuje.');
    return order;
  }
}
