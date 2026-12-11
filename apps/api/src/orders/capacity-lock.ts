import { type CalendarDate, COUNTED_STATUSES, toDbDate } from '../domain/index.js';
import type { Prisma } from '../generated/prisma/client.js';

/** Klíč advisory zámku pro dvojici (den, výrobek). Stejný řetězec = stejný zámek. */
export function capacityLockKey(date: CalendarDate, productId: string): string {
  return `capacity:${date}:${productId}`;
}

/**
 * Pravidlo 2: zamkne kapacitu výrobků na den do konce transakce (`pg_advisory_xact_lock`).
 *
 * - Zámky se berou **seřazené** podle id výrobku. Dvě objednávky se stejnými výrobky v jiném
 *   pořadí tak čekají jedna na druhou, místo aby se zablokovaly navzájem (deadlock).
 * - Klíč je 64bitový hash řetězce (`hashtextextended`). Kolize dvou různých dvojic je možná,
 *   ale neškodná: jen by na sebe zbytečně počkaly dvě nesouvisející objednávky.
 * - Zámek se uvolní sám s koncem transakce (commit i rollback), nejde ho zapomenout.
 * - Advisory zámek místo `SELECT … FOR UPDATE` na `Product`: zamyká jen daný den, ne výrobek
 *   pro všechny dny, a funguje i bez řádku, který by šlo zamknout.
 */
export async function lockCapacity(
  tx: Prisma.TransactionClient,
  date: CalendarDate,
  productIds: readonly string[],
): Promise<void> {
  const sorted = [...new Set(productIds)].sort();
  for (const productId of sorted) {
    // Postupně, ne jedním dotazem přes unnest: pořadí volání funkcí v jednom SELECTu Postgres nezaručuje.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${capacityLockKey(date, productId)}, 0))`;
  }
}

/**
 * Kolik kusů výrobků je na den objednáno ve stavech, které blokují kapacitu (NEW, PICKED_UP).
 * Volat **po** `lockCapacity` ve stejné transakci s izolací READ COMMITTED: každý dotaz bere
 * nový snapshot, takže vidí i objednávku, která držela zámek a mezitím se commitla.
 * (Pod REPEATABLE READ by snapshot vznikl už při prvním dotazu a součet by byl zastaralý.)
 */
export async function orderedPiecesInTx(
  tx: Prisma.TransactionClient,
  date: CalendarDate,
  productIds: readonly string[],
): Promise<Map<string, number>> {
  const rows = await tx.orderItem.groupBy({
    by: ['productId'],
    where: {
      productId: { in: [...productIds] },
      order: { pickupDate: toDbDate(date), status: { in: [...COUNTED_STATUSES] } },
    },
    _sum: { quantity: true },
  });
  const result = new Map<string, number>(productIds.map((id) => [id, 0]));
  for (const row of rows) result.set(row.productId, row._sum.quantity ?? 0);
  return result;
}
