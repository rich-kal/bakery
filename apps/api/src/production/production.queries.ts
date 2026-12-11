import { COUNTED_STATUSES, HISTORY_ORDERED_STATUSES, type CalendarDate } from '../domain/index.js';
import type { PrismaClient } from '../generated/prisma/client.js';

/** Stačí cokoli s `$queryRaw`: `PrismaService` i transakční klient. */
export type RawReader = Pick<PrismaClient, '$queryRaw'>;

export interface PlannedPieces {
  /** Kusy v objednávkách NEW + PICKED_UP (pravidlo 5, `COUNTED_STATUSES`). */
  ordered: number;
  /** Z toho kusy v objednávkách vytvořených v okamžiku uzávěrky nebo po něm. */
  afterCutoff: number;
}

/**
 * Objednané kusy na den `date` podle výrobku (stavy `COUNTED_STATUSES`, stejně jako
 * `common/ordered-pieces.ts`) a z nich kusy objednané od okamžiku `cutoff`.
 * Jeden agregační dotaz (GROUP BY productId s `FILTER`), žádné N+1. Prisma `groupBy` neumí
 * podmíněný součet ani filtr na sloupec objednávky, proto SQL.
 *
 * `createdAt` je `timestamp` bez zóny ukládaný v UTC; okamžik uzávěrky se proto převádí
 * výslovně na UTC, nezávisle na zóně spojení.
 */
export async function plannedPieces(
  db: RawReader,
  date: CalendarDate,
  cutoff: Date,
): Promise<Map<string, PlannedPieces>> {
  const rows = await db.$queryRaw<{ productId: string; ordered: number; afterCutoff: number }[]>`
    SELECT oi."productId" AS "productId",
           SUM(oi."quantity")::int AS "ordered",
           COALESCE(SUM(oi."quantity") FILTER (
             WHERE o."createdAt" >= (${cutoff.toISOString()}::timestamptz AT TIME ZONE 'UTC')
           ), 0)::int AS "afterCutoff"
    FROM "OrderItem" oi
    JOIN "Order" o ON o."id" = oi."orderId"
    WHERE o."pickupDate" = ${date}::date
      AND o."status"::text = ANY(${[...COUNTED_STATUSES]}::text[])
    GROUP BY oi."productId"`;
  return new Map(rows.map((row) => [row.productId, { ordered: row.ordered, afterCutoff: row.afterCutoff }]));
}

export interface HistoryPieces {
  date: CalendarDate;
  productId: string;
  /** Kusy ve všech objednávkách kromě zrušených (`HISTORY_ORDERED_STATUSES`). */
  ordered: number;
  pickedUp: number;
  noShow: number;
}

/**
 * Objednáno / vyzvednuto / nevyzvednuto podle dne a výrobku pro dny `dates`.
 * Jeden agregační dotaz (GROUP BY den, výrobek). Kombinace bez objednávek ve výsledku chybí.
 */
export async function historyPieces(db: RawReader, dates: readonly CalendarDate[]): Promise<HistoryPieces[]> {
  if (dates.length === 0) return [];
  return db.$queryRaw<HistoryPieces[]>`
    SELECT to_char(o."pickupDate", 'YYYY-MM-DD') AS "date",
           oi."productId" AS "productId",
           SUM(oi."quantity")::int AS "ordered",
           COALESCE(SUM(oi."quantity") FILTER (WHERE o."status" = 'PICKED_UP'), 0)::int AS "pickedUp",
           COALESCE(SUM(oi."quantity") FILTER (WHERE o."status" = 'NO_SHOW'), 0)::int AS "noShow"
    FROM "OrderItem" oi
    JOIN "Order" o ON o."id" = oi."orderId"
    WHERE o."pickupDate" = ANY(${[...dates]}::date[])
      AND o."status"::text = ANY(${[...HISTORY_ORDERED_STATUSES]}::text[])
    GROUP BY o."pickupDate", oi."productId"`;
}
