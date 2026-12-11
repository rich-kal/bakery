import type { OrderStatus, PickupOrderDto } from '@pekarna/api-client';

/**
 * Logika obrazovky výdeje bez Angularu: hledání, seskupení podle výdejního okna a souhrn.
 * Hledá se v seznamu dne, který už web má (desítky objednávek), takže filtr reaguje
 * na každé písmeno bez čekání na síť. Pravidla odpovídají parametru `q` v `GET /api/pickup`.
 */

const ZONE = 'Europe/Prague';

/** Malá písmena bez diakritiky: „Nováková“ → „novakova“. */
export function fold(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs').trim();
}

function digits(value: string): string {
  return value.replace(/\D/g, '');
}

/** Číslice telefonu bez předvolby +420 / 00420 (jen u čísla delšího než 9 číslic). */
function nationalDigits(value: string): string {
  const d = digits(value).replace(/^00/, '');
  return d.length > 9 && d.startsWith('420') ? d.slice(3) : d;
}

/** Vypadá dotaz jako telefon? Jen číslice, mezery, „+“, „-“, „/“ a aspoň 3 číslice. */
function phoneQuery(query: string): string | null {
  if (!/^[\d\s+\-/()]+$/.test(query)) {
    return null;
  }
  const d = nationalDigits(query);
  return d.length >= 3 ? d : null;
}

/**
 * Shoduje se objednávka s dotazem? Kód (velikost písmen nehraje roli), část jména bez diakritiky,
 * nebo část telefonu (aspoň 3 číslice, s mezerami i s +420). Prázdný dotaz = vše.
 */
export function matchesQuery(order: Pick<PickupOrderDto, 'code' | 'customerName' | 'phone'>, query: string): boolean {
  const q = fold(query);
  if (!q) {
    return true;
  }
  const compact = q.replace(/\s+/g, '');
  if (order.code.toLowerCase().includes(compact)) {
    return true;
  }
  if (fold(order.customerName).includes(q)) {
    return true;
  }
  const phone = phoneQuery(q);
  return phone !== null && nationalDigits(order.phone).includes(phone);
}

export function filterOrders<T extends Pick<PickupOrderDto, 'code' | 'customerName' | 'phone'>>(
  orders: readonly T[],
  query: string,
): T[] {
  return orders.filter((o) => matchesQuery(o, query));
}

/** „06:30“ → 390 minut od půlnoci; neplatný řetězec → null. */
function minutes(hhmm: string | undefined): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm ?? '');
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** „06:30-09:00“ → „6:30–9:00“. Jiný tvar se ukáže, jak přišel. */
export function slotLabel(slot: string): string {
  const [from, to] = slot.split('-');
  if (from === undefined || to === undefined || minutes(from) === null || minutes(to) === null) {
    return slot;
  }
  const short = (t: string) => t.replace(/^0(\d)/, '$1');
  return `${short(from)}–${short(to)}`;
}

/** Dnešní den a minuta od půlnoci v Europe/Prague (nezávisle na zóně prohlížeče). */
export function pragueNow(at: Date): { date: string; minute: number } {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: ZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts['year']}-${parts['month']}-${parts['day']}`,
    minute: Number(parts['hour']) * 60 + Number(parts['minute']),
  };
}

export type SlotTiming = 'current' | 'upcoming' | 'past' | 'other';

export interface SlotGroup<T> {
  slot: string;
  label: string;
  timing: SlotTiming;
  orders: T[];
}

/**
 * Seskupí objednávky podle výdejního okna. Když je `minute` (teď, jen pro dnešek), jde nahoru
 * právě probíhající okno, za ním další okna a dřívější okna na konec (zákazníci z nich ještě
 * můžou přijít, ale prodavačka je hledá méně často). Jindy chronologicky. Pořadí objednávek
 * uvnitř okna zůstává podle API (jméno).
 */
export function groupBySlot<T extends Pick<PickupOrderDto, 'pickupSlot'>>(
  orders: readonly T[],
  minute: number | null,
): SlotGroup<T>[] {
  const bySlot = new Map<string, T[]>();
  for (const order of orders) {
    const list = bySlot.get(order.pickupSlot) ?? [];
    list.push(order);
    bySlot.set(order.pickupSlot, list);
  }
  const groups = [...bySlot].map(([slot, list]): SlotGroup<T> => {
    const [from, to] = slot.split('-').map(minutes);
    let timing: SlotTiming = 'other';
    if (minute !== null && from != null && to != null) {
      timing = minute < from ? 'upcoming' : minute < to ? 'current' : 'past';
    }
    return { slot, label: slotLabel(slot), timing, orders: list };
  });
  const rank: Record<SlotTiming, number> = { current: 0, upcoming: 1, other: 1, past: 2 };
  const start = (g: SlotGroup<T>) => minutes(g.slot.split('-')[0]) ?? Number.MAX_SAFE_INTEGER;
  return groups.sort((a, b) => rank[a.timing] - rank[b.timing] || start(a) - start(b) || a.slot.localeCompare(b.slot));
}

export interface PickupSummary {
  pickedUp: number;
  remaining: number;
  noShow: number;
  total: number;
}

/** Souhrn dne: vyzvednuto, zbývá (NEW), nevyzvednuto (NO_SHOW). */
export function summarize(orders: readonly Pick<PickupOrderDto, 'status'>[]): PickupSummary {
  const count = (s: OrderStatus) => orders.filter((o) => o.status === s).length;
  return { pickedUp: count('PICKED_UP'), remaining: count('NEW'), noShow: count('NO_SHOW'), total: orders.length };
}

const STATUS_LABELS: Record<OrderStatus, string> = {
  NEW: 'Čeká na vyzvednutí',
  PICKED_UP: 'Vyzvednuto',
  NO_SHOW: 'Nevyzvednuto',
  CANCELLED: 'Zrušeno',
};

export function statusLabel(status: OrderStatus): string {
  return STATUS_LABELS[status];
}

/** Haléře → „21 Kč“ / „21,50 Kč“. */
export function formatPrice(halere: number): string {
  return new Intl.NumberFormat('cs-CZ', {
    style: 'currency',
    currency: 'CZK',
    minimumFractionDigits: halere % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(halere / 100);
}

/** Telefon s mezerami pro čtení: „777123456“ → „777 123 456“; už formátovaný se nemění. */
export function formatPhone(phone: string): string {
  return /^\d{9}$/.test(phone) ? phone.replace(/(\d{3})(\d{3})(\d{3})/, '$1 $2 $3') : phone;
}
