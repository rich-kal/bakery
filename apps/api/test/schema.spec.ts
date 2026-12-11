import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Prisma, PrismaClient } from '../src/generated/prisma/client.js';

/**
 * Ověří migraci proti skutečné DB: CHECK omezení (ručně v SQL), unikátní klíče a mazání položek.
 * Běží, když je k dispozici databáze s aplikovanými migracemi (CI: Postgres 17; lokálně DATABASE_URL).
 * Každý případ běží v transakci, která se vždy vrátí zpět, takže v DB nic nezůstane.
 */
const databaseUrl = process.env['DATABASE_URL'];

class Rollback extends Error {}

describe.runIf(databaseUrl)('databázové schéma (migrace)', () => {
  let prisma: PrismaClient;

  beforeAll(() => {
    prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  /** Spustí `fn` v transakci a vždy ji vrátí zpět; vrací chybu z DB, nebo `undefined`. */
  async function inRollback(fn: (tx: Prisma.TransactionClient) => Promise<unknown>): Promise<unknown> {
    try {
      await prisma.$transaction(async (tx) => {
        await fn(tx);
        throw new Rollback();
      });
    } catch (error) {
      return error instanceof Rollback ? undefined : error;
    }
    return undefined;
  }

  const product = (overrides: Partial<Prisma.ProductUncheckedCreateInput> = {}) => ({
    name: 'Rohlík',
    priceHalere: 350,
    bakeDays: [1, 2, 3, 4, 5, 6],
    ...overrides,
  });

  let seq = 0;
  const order = (overrides: Partial<Prisma.OrderUncheckedCreateInput> = {}) => {
    seq += 1;
    return {
      code: `K7P${seq % 10}`,
      pickupDate: new Date('2099-01-01'),
      pickupSlot: '06:30-09:00',
      customerName: 'Jana Nováková',
      phone: '+420777123456',
      cancelToken: `token-${Date.now()}-${seq}`,
      ...overrides,
    };
  };

  /**
   * Založí `Settings` v transakci. Řádek `id = 1` už může existovat (seed), proto ho nejdřív smaže;
   * smazání se s celou transakcí vrátí zpět.
   */
  async function settingsCreate(tx: Prisma.TransactionClient, data: Prisma.SettingsCreateInput) {
    await tx.settings.deleteMany();
    return tx.settings.create({ data });
  }

  /** Chyba z porušeného CHECK omezení (Postgres 23514) s názvem omezení. */
  async function expectCheckViolation(constraint: string, fn: (tx: Prisma.TransactionClient) => Promise<unknown>) {
    const error = await inRollback(fn);
    expect(error, `čekáme porušení ${constraint}`).toBeDefined();
    expect(String((error as Error).message) + JSON.stringify(error)).toContain(constraint);
  }

  it('platný výrobek, objednávka s položkou a nastavení projdou', async () => {
    const error = await inRollback(async (tx) => {
      const p = await tx.product.create({ data: product({ dailyLimit: 0, bufferPct: 1 }) });
      await tx.order.create({
        data: { ...order(), items: { create: [{ productId: p.id, quantity: 1, priceHalere: 0 }] } },
      });
      await settingsCreate(tx, { bakeryName: 'Pekárna', phone: '+420777123456', address: 'Náves 1' });
    });
    expect(error).toBeUndefined();
  });

  it('quantity > 0', async () => {
    await expectCheckViolation('OrderItem_quantity_check', async (tx) => {
      const p = await tx.product.create({ data: product() });
      await tx.order.create({
        data: { ...order(), items: { create: [{ productId: p.id, quantity: 0, priceHalere: 350 }] } },
      });
    });
  });

  it('priceHalere >= 0 u výrobku i položky', async () => {
    await expectCheckViolation('Product_priceHalere_check', (tx) =>
      tx.product.create({ data: product({ priceHalere: -1 }) }),
    );
    await expectCheckViolation('OrderItem_priceHalere_check', async (tx) => {
      const p = await tx.product.create({ data: product() });
      await tx.order.create({
        data: { ...order(), items: { create: [{ productId: p.id, quantity: 1, priceHalere: -1 }] } },
      });
    });
  });

  it('dailyLimit je null nebo >= 0', async () => {
    await expectCheckViolation('Product_dailyLimit_check', (tx) =>
      tx.product.create({ data: product({ dailyLimit: -1 }) }),
    );
    expect(await inRollback((tx) => tx.product.create({ data: product({ dailyLimit: null }) }))).toBeUndefined();
  });

  it('bufferPct je mezi 0 a 1, bufferPcs nezáporné', async () => {
    await expectCheckViolation('Product_bufferPct_check', (tx) =>
      tx.product.create({ data: product({ bufferPct: 1.5 }) }),
    );
    await expectCheckViolation('Product_bufferPct_check', (tx) =>
      tx.product.create({ data: product({ bufferPct: -0.1 }) }),
    );
    await expectCheckViolation('Product_bufferPcs_check', (tx) =>
      tx.product.create({ data: product({ bufferPcs: -1 }) }),
    );
  });

  it('dny v týdnu jen 1–7', async () => {
    await expectCheckViolation('Product_bakeDays_check', (tx) =>
      tx.product.create({ data: product({ bakeDays: [0, 1] }) }),
    );
    await expectCheckViolation('Settings_openDays_check', (tx) =>
      settingsCreate(tx, { bakeryName: 'P', phone: '+420777123456', address: 'A', openDays: [8] }),
    );
  });

  it('dny v týdnu nejsou NULL (jinak by obešly CHECK), výchozí je prázdné pole', async () => {
    const nullBakeDays = await inRollback(
      (tx) =>
        tx.$executeRaw`INSERT INTO "Product" (id, name, "priceHalere", "bakeDays") VALUES ('null-days', 'X', 100, NULL)`,
    );
    expect(JSON.stringify(nullBakeDays) + String(nullBakeDays)).toMatch(/23502|null value|bakeDays/);

    const nullOpenDays = await inRollback(async (tx) => {
      await tx.settings.deleteMany();
      await tx.$executeRaw`INSERT INTO "Settings" (id, "bakeryName", phone, address, "openDays") VALUES (1, 'P', '+420777123456', 'A', NULL)`;
    });
    expect(JSON.stringify(nullOpenDays) + String(nullOpenDays)).toMatch(/23502|null value|openDays/);

    const defaults = await inRollback(async (tx) => {
      await tx.$executeRaw`INSERT INTO "Product" (id, name, "priceHalere") VALUES ('default-days', 'X', 100)`;
      const p = await tx.product.findUniqueOrThrow({ where: { id: 'default-days' } });
      expect(p.bakeDays).toEqual([]);
    });
    expect(defaults).toBeUndefined();
  });

  it('telefon objednávky je normalizovaný +420XXXXXXXXX', async () => {
    for (const phone of ['777123456', '+420 777 123 456', '+421777123456', '+420077123456', '+4207771234567']) {
      await expectCheckViolation('Order_phone_check', (tx) => tx.order.create({ data: order({ phone }) }));
    }
    expect(await inRollback((tx) => tx.order.create({ data: order({ phone: '+420224123456' }) }))).toBeUndefined();
  });

  it('Settings je jediný řádek (id = 1)', async () => {
    await expectCheckViolation('Settings_singleton_check', (tx) =>
      settingsCreate(tx, { id: 2, bakeryName: 'P', phone: '+420777123456', address: 'A' }),
    );
  });

  it('kód rezervace je unikátní v rámci dne, jiný den může mít stejný kód', async () => {
    const sameDay = await inRollback(async (tx) => {
      await tx.order.create({ data: order({ code: 'K7P2' }) });
      await tx.order.create({ data: order({ code: 'K7P2' }) });
    });
    expect(sameDay).toBeInstanceOf(Prisma.PrismaClientKnownRequestError);
    expect((sameDay as Prisma.PrismaClientKnownRequestError).code).toBe('P2002');

    const otherDay = await inRollback(async (tx) => {
      await tx.order.create({ data: order({ code: 'K7P2' }) });
      await tx.order.create({ data: order({ code: 'K7P2', pickupDate: new Date('2099-01-02') }) });
    });
    expect(otherDay).toBeUndefined();
  });

  it('smazání objednávky smaže i její položky', async () => {
    const error = await inRollback(async (tx) => {
      const p = await tx.product.create({ data: product() });
      const o = await tx.order.create({
        data: { ...order(), items: { create: [{ productId: p.id, quantity: 2, priceHalere: 350 }] } },
      });
      await tx.order.delete({ where: { id: o.id } });
      expect(await tx.orderItem.count({ where: { orderId: o.id } })).toBe(0);
    });
    expect(error).toBeUndefined();
  });
});
