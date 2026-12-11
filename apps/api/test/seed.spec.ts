import { PrismaPg } from '@prisma/adapter-pg';
import { hash, verify } from 'argon2';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { orderedPieces } from '../src/catalog/ordered-pieces.js';
import { fromDbDate } from '../src/domain/time.js';
import { type Prisma, PrismaClient } from '../src/generated/prisma/client.js';
import { buildDemoData } from '../src/seed/demo-data.js';
import { DEMO_OWNER_EMAIL, DEMO_STAFF_EMAIL, type SeedAccount, writeDemoData } from '../src/seed/seed.js';

/**
 * Seed proti skutečné DB (CI: Postgres 17; lokálně DATABASE_URL s migracemi). Celý běh je
 * v transakci, která se na konci vrátí zpět: seed maže objednávky, sortiment i nastavení
 * a ostatní integrační testy (a lokální vývojová data) to nesmí ovlivnit.
 */
const databaseUrl = process.env['DATABASE_URL'];

class Rollback extends Error {}

/** Pátek 11. 12. 2026, 9:00 v Praze. */
const NOW = new Date('2026-12-11T09:00:00+01:00');

/** Obsah DB bez náhodných id a tokenů, aby šly porovnat dva běhy seedu. */
async function snapshot(tx: Prisma.TransactionClient) {
  const products = await tx.product.findMany({ orderBy: { sortOrder: 'asc' } });
  const names = new Map(products.map((product) => [product.id, product.name]));
  const orders = await tx.order.findMany({
    orderBy: [{ pickupDate: 'asc' }, { code: 'asc' }],
    include: { items: { orderBy: { productId: 'asc' } } },
  });
  return {
    settings: await tx.settings.findMany(),
    closedDays: await tx.closedDay.findMany({ orderBy: { date: 'asc' } }),
    products: products.map(({ id: _id, ...product }) => product),
    orders: orders.map(({ id: _id, cancelToken: _token, items, ...order }) => ({
      ...order,
      items: items
        .map(({ productId, quantity, priceHalere }) => ({ product: names.get(productId), quantity, priceHalere }))
        .sort((a, b) => String(a.product).localeCompare(String(b.product))),
    })),
  };
}

describe.runIf(databaseUrl)('seed demo dat (DB)', () => {
  let prisma: PrismaClient;
  let accounts: SeedAccount[];

  beforeAll(async () => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
    accounts = [
      { email: DEMO_OWNER_EMAIL, name: 'Majitel', role: 'OWNER', passwordHash: await hash('owner-test') },
      { email: DEMO_STAFF_EMAIL, name: 'Prodej', role: 'STAFF', passwordHash: await hash('staff-test') },
    ];
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('zapíše data podle pravidel a druhý běh dá stejná data', async () => {
    const data = buildDemoData(NOW);
    let checked = false;

    await expect(
      prisma.$transaction(
        async (tx) => {
          const summary = await writeDemoData(tx, data, accounts);
          expect(summary.orders).toBe(data.orders.length);
          expect(await tx.order.count()).toBe(data.orders.length);
          expect(await tx.product.count()).toBe(10);
          expect(await tx.settings.count()).toBe(1);
          expect(await tx.closedDay.count({ where: { date: { gt: new Date('2026-12-11') } } })).toBeGreaterThan(0);

          // Účty s argon2 hashem.
          const owner = await tx.user.findUniqueOrThrow({ where: { email: DEMO_OWNER_EMAIL } });
          const staff = await tx.user.findUniqueOrThrow({ where: { email: DEMO_STAFF_EMAIL } });
          expect(owner.role).toBe('OWNER');
          expect(staff.role).toBe('STAFF');
          expect(owner.passwordHash).toMatch(/^\$argon2id\$/);
          expect(await verify(owner.passwordHash, 'owner-test')).toBe(true);

          // Pravidlo 2: objednané kusy (NEW + PICKED_UP, stejný dotaz jako katalog) nepřekročí limit.
          const products = await tx.product.findMany();
          const days = await tx.order.findMany({ distinct: ['pickupDate'], select: { pickupDate: true } });
          for (const { pickupDate } of days) {
            const ordered = await orderedPieces(tx, fromDbDate(pickupDate));
            for (const product of products) {
              if (product.dailyLimit !== null) {
                expect(ordered.get(product.id) ?? 0).toBeLessThanOrEqual(product.dailyLimit);
              }
            }
          }

          // Pravidlo 3: vánočka jen v pátek a v sobotu, nic v neděli.
          const weekdays = await tx.$queryRaw<{ name: string; dow: number }[]>`
            SELECT DISTINCT p."name", EXTRACT(ISODOW FROM o."pickupDate")::int AS dow
            FROM "OrderItem" i JOIN "Order" o ON o."id" = i."orderId" JOIN "Product" p ON p."id" = i."productId"`;
          expect(new Set(weekdays.filter((row) => row.name.startsWith('Vánočka')).map((row) => row.dow))).toEqual(
            new Set([5, 6]),
          );
          expect(weekdays.some((row) => row.dow === 7)).toBe(false);

          // Podíl nevyzvednutých v historii.
          const past = await tx.order.groupBy({
            by: ['status'],
            where: { pickupDate: { lt: new Date('2026-12-11') } },
            _count: true,
          });
          const total = past.reduce((sum, row) => sum + row._count, 0);
          const noShow = past.find((row) => row.status === 'NO_SHOW')?._count ?? 0;
          expect(noShow / total).toBeGreaterThanOrEqual(0.05);
          expect(noShow / total).toBeLessThanOrEqual(0.1);

          // Idempotence: druhý běh smaže a zapíše totéž (kromě id a tokenů); tokeny jsou unikátní.
          const first = await snapshot(tx);
          const tokens = new Set(
            (await tx.order.findMany({ select: { cancelToken: true } })).map((o) => o.cancelToken),
          );
          await writeDemoData(tx, buildDemoData(NOW), accounts);
          expect(await snapshot(tx)).toEqual(first);
          expect(await tx.user.count({ where: { email: { in: [DEMO_OWNER_EMAIL, DEMO_STAFF_EMAIL] } } })).toBe(2);
          const newTokens = await tx.order.findMany({ select: { cancelToken: true } });
          expect(newTokens.some((o) => tokens.has(o.cancelToken))).toBe(false);

          checked = true;
          throw new Rollback();
        },
        { timeout: 60_000 },
      ),
    ).rejects.toBeInstanceOf(Rollback);
    expect(checked).toBe(true);
  }, 90_000);
});
