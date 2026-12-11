import { randomBytes } from 'node:crypto';
import { toDbDate } from '../domain/time.js';
import type { Prisma } from '../generated/prisma/client.js';
import { CANCEL_TOKEN_BYTES } from '../orders/order-secrets.js';
import type { DemoData, ProductKey } from './demo-data.js';

/** Stačí transakční klient (`$transaction`), seed tak jde celý vrátit zpět (testy) nebo nic nezapsat. */
export type SeedDb = Prisma.TransactionClient;

export interface SeedAccount {
  email: string;
  name: string;
  role: 'OWNER' | 'STAFF';
  /** Hash hesla (argon2), heslo samotné sem nikdy nedáváme. */
  passwordHash: string;
}

export const DEMO_OWNER_EMAIL = 'majitel@pekarna.berich.cz';
export const DEMO_STAFF_EMAIL = 'prodej@pekarna.berich.cz';

export interface SeedSummary {
  products: number;
  closedDays: number;
  orders: number;
  items: number;
  users: number;
}

/** Tajný token pro zrušení objednávky odkazem, stejný formát jako `OrderSecrets.cancelToken`. */
export function randomCancelToken(): string {
  return randomBytes(CANCEL_TOKEN_BYTES).toString('base64url');
}

/**
 * Smaže demo data (objednávky, sortiment, zavřené dny, nastavení) a zapíše je znovu z `data`.
 * Účty se jen založí nebo aktualizují (podle e-mailu), jiné účty zůstanou.
 * Volá se uvnitř transakce: při chybě se nezapíše nic a stará data zůstanou.
 */
export async function writeDemoData(
  db: SeedDb,
  data: DemoData,
  accounts: readonly SeedAccount[],
  cancelToken: () => string = randomCancelToken,
): Promise<SeedSummary> {
  await db.order.deleteMany(); // položky smaže kaskáda
  await db.product.deleteMany();
  await db.closedDay.deleteMany();
  await db.settings.deleteMany();

  await db.settings.create({ data: { id: 1, ...data.settings } });
  await db.closedDay.createMany({
    data: data.closedDays.map((day) => ({ date: toDbDate(day.date), reason: day.reason })),
  });

  const productIds = new Map<ProductKey, string>();
  for (const { key, ...product } of data.products) {
    const created = await db.product.create({ data: product, select: { id: true } });
    productIds.set(key, created.id);
  }

  const tokens = data.orders.map(() => cancelToken());
  const created = await db.order.createManyAndReturn({
    data: data.orders.map(({ items: _items, pickupDate, ...order }, index) => ({
      ...order,
      pickupDate: toDbDate(pickupDate),
      cancelToken: tokens[index] as string,
    })),
    select: { id: true, cancelToken: true },
  });
  const orderIds = new Map(created.map((order) => [order.cancelToken, order.id]));

  const items = data.orders.flatMap((order, index) => {
    const orderId = orderIds.get(tokens[index] as string);
    if (!orderId) throw new Error(`Seed: objednávka ${order.code} se nezapsala.`);
    return order.items.map((item) => {
      const productId = productIds.get(item.product);
      if (!productId) throw new Error(`Seed: neznámý výrobek ${item.product}.`);
      return { orderId, productId, quantity: item.quantity, priceHalere: item.priceHalere };
    });
  });
  await db.orderItem.createMany({ data: items });

  for (const account of accounts) {
    const { email, ...rest } = account;
    await db.user.upsert({ where: { email }, create: account, update: rest });
  }

  return {
    products: data.products.length,
    closedDays: data.closedDays.length,
    orders: data.orders.length,
    items: items.length,
    users: accounts.length,
  };
}
