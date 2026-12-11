import { COUNTED_STATUSES } from '../domain/order-status.js';
import { type CalendarDate, toDbDate } from '../domain/time.js';
import type { Prisma } from '../generated/prisma/client.js';

/** Stačí cokoli s `orderItem`: `PrismaService` i transakční klient `tx` z `$transaction`. */
export type OrderItemReader = Pick<Prisma.TransactionClient, 'orderItem'>;

/**
 * Objednané kusy podle výrobku na den vyzvednutí `date`, jen objednávky ve stavech, které
 * blokují kapacitu (`COUNTED_STATUSES` = NEW + PICKED_UP; pravidla 2 a 5).
 * Jeden agregační dotaz (GROUP BY productId), žádné N+1.
 *
 * `productIds` zúží výsledek na dané výrobky (prázdné pole = prázdná mapa bez dotazu).
 * Výrobek bez objednávek v mapě chybí, ber ho jako 0.
 *
 * Pro kontrolu kapacity při vytváření objednávky volej s `tx` uvnitř transakce (READ COMMITTED),
 * až po advisory zámku (den, výrobek) z `orders/capacity-lock.ts` (`lockCapacity`), aby součet
 * zahrnoval i objednávku, která zámek držela předtím. Řádky výrobků se nezamykají.
 */
export async function orderedPieces(
  db: OrderItemReader,
  date: CalendarDate,
  productIds?: readonly string[],
): Promise<Map<string, number>> {
  if (productIds?.length === 0) return new Map();
  const rows = await db.orderItem.groupBy({
    by: ['productId'],
    where: {
      ...(productIds ? { productId: { in: [...productIds] } } : {}),
      order: { is: { pickupDate: toDbDate(date), status: { in: [...COUNTED_STATUSES] } } },
    },
    _sum: { quantity: true },
  });
  return new Map(rows.map((row) => [row.productId, row._sum.quantity ?? 0]));
}
