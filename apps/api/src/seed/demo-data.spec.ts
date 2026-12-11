import { describe, expect, it } from 'vitest';
import { normalizePhone } from '../common/phone.js';
import { isProductAvailable } from '../domain/availability.js';
import { cutoffInstant } from '../domain/cutoff.js';
import { isReservationCode } from '../domain/reservation-code.js';
import { addDays, type CalendarDate, isoWeekday, pragueInstant } from '../domain/time.js';
import { buildDemoData, czechHolidays, type DemoData, HISTORY_DAYS } from './demo-data.js';

const d = (value: string) => value as CalendarDate;
/** Pátek 11. 12. 2026, 9:00 v Praze. */
const NOW = new Date('2026-12-11T09:00:00+01:00');

/** Několik různých „dnes“: neděle, sobota večer, přechod na letní čas, Velikonoce v historii, Silvestr. */
const OTHER_NOWS = [
  new Date('2026-12-13T12:00:00+01:00'),
  new Date('2026-12-19T20:00:00+01:00'),
  new Date('2027-03-29T06:00:00+02:00'),
  new Date('2027-04-20T15:00:00+02:00'),
  new Date('2026-12-31T23:30:00+01:00'),
];

function checkRules(data: DemoData, now: Date): void {
  const closed = new Set(data.closedDays.map((day) => day.date));
  const products = new Map(data.products.map((product) => [product.key, product]));
  const used = new Map<string, number>();
  const codes = new Set<string>();

  for (const order of data.orders) {
    // Pravidlo 3: jen otevřený den, který není zavřený.
    expect(data.settings.openDays).toContain(isoWeekday(order.pickupDate));
    expect(closed.has(order.pickupDate)).toBe(false);
    // Pravidlo 6: platný kód, unikátní v rámci dne.
    expect(isReservationCode(order.code)).toBe(true);
    const dayCode = `${order.pickupDate}/${order.code}`;
    expect(codes.has(dayCode)).toBe(false);
    codes.add(dayCode);
    // Telefon normalizovaný, okno z nastavení.
    expect(normalizePhone(order.phone)).toBe(order.phone);
    expect(data.settings.pickupSlots).toContain(order.pickupSlot);
    expect(order.items.length).toBeGreaterThan(0);
    // Nic nevzniklo v budoucnosti; web jen do uzávěrky.
    expect(order.createdAt.getTime()).toBeLessThanOrEqual(now.getTime());
    if (order.source === 'WEB') {
      expect(order.createdAt.getTime()).toBeLessThan(cutoffInstant(order.pickupDate, '14:00').getTime());
    }
    if (order.status === 'PICKED_UP') {
      const [from, to] = order.pickupSlot.split('-') as [string, string];
      expect(order.pickedUpAt!.getTime()).toBeGreaterThanOrEqual(pragueInstant(order.pickupDate, from).getTime());
      expect(order.pickedUpAt!.getTime()).toBeLessThanOrEqual(pragueInstant(order.pickupDate, to).getTime());
    } else {
      expect(order.pickedUpAt).toBeNull();
    }

    for (const item of order.items) {
      const product = products.get(item.product)!;
      expect(isProductAvailable(product, order.pickupDate)).toBe(true);
      // Cena v haléřích z ceníku, celé kladné kusy.
      expect(item.priceHalere).toBe(product.priceHalere);
      expect(Number.isInteger(item.priceHalere)).toBe(true);
      expect(Number.isInteger(item.quantity) && item.quantity > 0).toBe(true);
      if (order.status !== 'CANCELLED') {
        const key = `${order.pickupDate}/${item.product}`;
        used.set(key, (used.get(key) ?? 0) + item.quantity);
      }
    }
  }

  // Pravidlo 2: součet kusů na den nepřekročí limit.
  for (const [key, quantity] of used) {
    const limit = products.get(key.split('/')[1] as never)!.dailyLimit;
    if (limit !== null) expect(quantity, key).toBeLessThanOrEqual(limit);
  }
}

describe('demo data (seed)', () => {
  const data = buildDemoData(NOW);
  const past = data.orders.filter((order) => order.pickupDate < data.today);
  const upcoming = data.orders.filter((order) => order.pickupDate >= data.today);

  it('je deterministická: stejné „teď“ dá stejná data, jiný seed jiná', () => {
    expect(buildDemoData(NOW)).toEqual(data);
    expect(buildDemoData(NOW, 1).orders).not.toEqual(data.orders);
  });

  it('sortiment podle zadání, ceny v haléřích, vánočka jen pá/so, limity a rezervy', () => {
    expect(data.products.map((product) => product.name)).toEqual([
      'Chléb kmínový 1 kg',
      'Chléb žitný 750 g',
      'Kváskový chléb 900 g',
      'Rohlík',
      'Kaiserka',
      'Houska',
      'Vánočka 400 g',
      'Koláč tvarohový',
      'Koláč makový',
      'Buchta povidlová',
    ]);
    for (const product of data.products) expect(Number.isInteger(product.priceHalere)).toBe(true);
    expect(data.products.find((product) => product.key === 'vanocka')!.bakeDays).toEqual([5, 6]);
    expect(data.products.some((product) => product.dailyLimit !== null)).toBe(true);
    expect(data.products.some((product) => product.bufferPcs > 0)).toBe(true);
    expect(data.products.some((product) => product.bufferPct > 0)).toBe(true);
  });

  it('nastavení: uzávěrka 14:00, tři výdejní okna, po–so, zavírací doba 17:00', () => {
    expect(data.settings).toMatchObject({
      cutoffTime: '14:00',
      pickupSlots: ['06:30-09:00', '09:00-12:00', '14:00-17:00'],
      openDays: [1, 2, 3, 4, 5, 6],
      closingTime: '17:00',
    });
    expect(data.settings.bakeryName).not.toBe('');
  });

  it('zavřené dny jsou svátky, aspoň jeden v budoucnu', () => {
    expect(data.closedDays.some((day) => day.date > data.today)).toBe(true);
    expect(data.closedDays).toContainEqual({ date: d('2026-12-24'), reason: 'Štědrý den' });
    // Svátek v historii (17. 11.) bez objednávek.
    expect(data.orders.some((order) => order.pickupDate === d('2026-11-17'))).toBe(false);
  });

  it('dodržuje pravidla pro dny, výrobky, limity, kódy a telefony', () => {
    checkRules(data, NOW);
    for (const now of OTHER_NOWS) checkRules(buildDemoData(now), now);
  });

  it('historie 4 týdny: víc objednávek v pátek a sobotu, 5–10 % nevyzvednutých, pár zrušených', () => {
    const days = new Set(past.map((order) => order.pickupDate));
    expect([...days].sort()[0]).toBe(addDays(data.today, -HISTORY_DAYS));
    expect(days.size).toBeGreaterThanOrEqual(20);

    const perDay = (weekdays: number[]) => {
      const orders = past.filter((order) => weekdays.includes(isoWeekday(order.pickupDate)));
      const count = new Set(orders.map((order) => order.pickupDate)).size;
      return orders.length / count;
    };
    expect(perDay([5, 6])).toBeGreaterThan(perDay([1, 2, 3, 4]) * 1.4);

    const share = (status: string) => past.filter((order) => order.status === status).length / past.length;
    expect(share('NO_SHOW')).toBeGreaterThanOrEqual(0.05);
    expect(share('NO_SHOW')).toBeLessThanOrEqual(0.1);
    expect(share('CANCELLED')).toBeGreaterThan(0);
    expect(share('CANCELLED')).toBeLessThan(0.05);
    expect(past.every((order) => order.status !== 'NEW')).toBe(true);
  });

  it('objednávky na dnešek, zítřek a pozítří jsou nové (nebo zrušené)', () => {
    expect(new Set(upcoming.map((order) => order.pickupDate))).toEqual(
      new Set([d('2026-12-11'), d('2026-12-12'), d('2026-12-14')]), // neděle 13. 12. zavřeno
    );
    expect(upcoming.every((order) => order.status === 'NEW' || order.status === 'CANCELLED')).toBe(true);
  });

  it('zdroje WEB / PHONE / COUNTER a opakující se zákazníci se stejným jménem', () => {
    expect(new Set(data.orders.map((order) => order.source))).toEqual(new Set(['WEB', 'PHONE', 'COUNTER']));
    const byPhone = new Map<string, Set<string>>();
    for (const order of data.orders) {
      byPhone.set(order.phone, (byPhone.get(order.phone) ?? new Set()).add(order.customerName));
    }
    for (const names of byPhone.values()) expect(names.size).toBe(1);
    const counts = [...byPhone.keys()].map((phone) => data.orders.filter((order) => order.phone === phone).length);
    expect(counts.filter((count) => count >= 10).length).toBeGreaterThanOrEqual(10);
    // Jeden zákazník má na den nejvýš jednu objednávku.
    expect(new Set(data.orders.map((order) => `${order.pickupDate}/${order.phone}`)).size).toBe(data.orders.length);
  });
});

describe('czechHolidays', () => {
  it('počítá Velikonoce (Velký pátek, Velikonoční pondělí)', () => {
    const dates = czechHolidays(2027).map((day) => day.date);
    expect(dates).toContain('2027-03-26');
    expect(dates).toContain('2027-03-29');
    expect(czechHolidays(2026).map((day) => day.date)).toEqual(
      expect.arrayContaining(['2026-04-03', '2026-04-06', '2026-12-24']),
    );
    expect(dates).toHaveLength(13);
  });
});
