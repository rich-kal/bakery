import { describe, expect, it, vi } from 'vitest';
import { FixedClock } from '../common/clock.js';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderSecrets } from './order-secrets.js';
import type { OrderingSettings } from './ordering-settings.js';

const settings = {
  forDay: async () => ({
    rules: { cutoffTime: '14:00', daysAhead: 7, openDays: [1, 2, 3, 4, 5, 6, 7] },
    pickupSlots: ['06:30-09:00'],
    closedDays: [],
  }),
} as unknown as OrderingSettings;

const input = {
  pickupDate: '2026-12-12',
  pickupSlot: '06:30-09:00',
  items: [{ productId: 'a', quantity: 1 }],
  customerName: 'Jana',
  phone: '777123456',
};

const uniqueViolation = () =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test' });

function service($transaction: ReturnType<typeof vi.fn>) {
  return new OrderCreationService(
    { $transaction } as unknown as PrismaService,
    settings,
    new OrderSecrets(),
    new FixedClock(new Date('2026-12-11T09:00:00Z')),
  );
}

describe('OrderCreationService: opakování při kolizi kódu rezervace', () => {
  it('kolize kódu (P2002) se souběžnou objednávkou → celá transakce znovu', async () => {
    const created = { code: 'K7P2' };
    const tx = vi.fn().mockRejectedValueOnce(uniqueViolation()).mockResolvedValueOnce(created);
    await expect(service(tx).create(input, { actor: 'customer', source: 'WEB' })).resolves.toBe(created);
    expect(tx).toHaveBeenCalledTimes(2);
    expect(tx.mock.calls[0]?.[1]).toMatchObject({ isolationLevel: 'ReadCommitted' });
  });

  it('po 5 kolizích to vzdá a chybu pošle dál', async () => {
    const tx = vi.fn().mockImplementation(() => Promise.reject(uniqueViolation()));
    await expect(service(tx).create(input, { actor: 'customer', source: 'WEB' })).rejects.toMatchObject({
      code: 'P2002',
    });
    expect(tx).toHaveBeenCalledTimes(5);
  });

  it('jiná chyba se neopakuje', async () => {
    const tx = vi.fn().mockRejectedValue(new Error('spojení spadlo'));
    await expect(service(tx).create(input, { actor: 'customer', source: 'WEB' })).rejects.toThrow('spojení spadlo');
    expect(tx).toHaveBeenCalledTimes(1);
  });

  it('bez nastavení pekárny → BAKERY_NOT_CONFIGURED (503)', async () => {
    const svc = new OrderCreationService(
      { $transaction: vi.fn() } as unknown as PrismaService,
      { forDay: async () => null } as unknown as OrderingSettings,
      new OrderSecrets(),
      new FixedClock(new Date('2026-12-11T09:00:00Z')),
    );
    await expect(svc.create(input, { actor: 'customer', source: 'WEB' })).rejects.toMatchObject({
      code: 'BAKERY_NOT_CONFIGURED',
      status: 503,
    });
  });
});
