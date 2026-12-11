import { type CalendarDate, COUNTED_STATUSES, toDbDate } from '../domain/index.js';
import type { Prisma } from '../generated/prisma/client.js';

/** Klíč advisory zámku pro dvojici (den, výrobek). Stejný řetězec = stejný zámek. */
export function capacityLockKey(date: CalendarDate, productId: string): string {
  return `capacity:${date}:${productId}`;
}

/**
 * Pravidlo 2: zamkne kapacitu výrobků na den do konce transakce (`pg_advisory_xact_lock`).
 *
 * - Klíč zámku je 64bitový hash řetězce (`hashtextextended`). Klíče se spočítají jedním dotazem
 *   a zamykají **seřazené podle hodnoty klíče** (a bez duplicit). Pořadí zámků je tak pro všechny
 *   transakce stejné i v případě, že by dvě různé dvojice (den, výrobek) měly stejný hash:
 *   dvě objednávky se stejnými výrobky v jiném pořadí na sebe jen počkají, deadlock nevznikne.
 * - Kolize hashe je neškodná: nesouvisející objednávky by na sebe zbytečně počkaly.
 * - Zámek se uvolní sám s koncem transakce (commit i rollback), nejde ho zapomenout.
 * - Advisory zámek místo `SELECT … FOR UPDATE` na `Product`: zamyká jen daný den, ne výrobek
 *   pro všechny dny, a funguje i bez řádku, který by šlo zamknout.
 */
export async function lockCapacity(
  tx: Prisma.TransactionClient,
  date: CalendarDate,
  productIds: readonly string[],
): Promise<void> {
  if (productIds.length === 0) return;
  const names = productIds.map((productId) => capacityLockKey(date, productId));
  const rows = await tx.$queryRaw<{ key: string }[]>`
    SELECT DISTINCT hashtextextended(name, 0)::text AS key FROM unnest(${names}::text[]) AS name`;
  const keys = sortLockKeys(rows.map((row) => row.key));
  for (const key of keys) {
    // Postupně, ne jedním dotazem: pořadí volání funkcí v jednom SELECTu Postgres nezaručuje.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(${key}::bigint)`;
  }
}

/** Seřadí klíče zámků (bigint jako text) číselně a vzestupně, bez duplicit. */
export function sortLockKeys(keys: readonly string[]): string[] {
  return [...new Set(keys)].sort((a, b) => {
    const x = BigInt(a);
    const y = BigInt(b);
    return x < y ? -1 : x > y ? 1 : 0;
  });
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
