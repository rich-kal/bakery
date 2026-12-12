import type { OrderStatus, PickupOrderDto } from '@pekarna/api-client';

/**
 * Logika obrazovky výdeje bez Angularu: hledání, seskupení podle výdejního okna a souhrn.
 * Hledá se v seznamu dne, který už web má (desítky objednávek), takže filtr reaguje
 * na každé písmeno bez čekání na síť. Hledání je převzaté 1:1 z API
 * (`apps/api/src/pickup/pickup-search.ts`, parametr `q` v `GET /api/pickup`), se stejnými testy:
 * web a API musí najít totéž.
 */

const ZONE = 'Europe/Prague';

type Searchable = Pick<PickupOrderDto, 'code' | 'customerName' | 'phone'>;

/** Text pro porovnání: malá písmena, bez diakritiky, jedna mezera mezi slovy. */
export function foldText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Dotaz vypadá jako telefon: jen číslice a oddělovače (mezera, +, -, ., /, závorky). */
const PHONE_QUERY = /^[\d\s+\-./()]+$/;
/** Kratší číselný dotaz by našel skoro každé číslo. */
const MIN_PHONE_DIGITS = 3;
/** Kód rezervace má 4 znaky bez mezer. */
const CODE_QUERY = /^[a-z0-9]{1,4}$/i;
const CODE_LENGTH = 4;

export interface PickupQuery {
  /** Kód velkými písmeny (pro začátek kódu), nebo null, když dotaz kódem být nemůže. */
  code: string | null;
  /** Text pro hledání ve jménu (bez diakritiky, malými). */
  name: string;
  /** Číslice telefonu bez úvodních `00`, nebo null, když dotaz telefonem není. */
  phoneDigits: string | null;
}

/** Rozebere dotaz jednou pro celý seznam. Prázdný dotaz vrátí null (= bez filtru). */
export function parsePickupQuery(raw: string | undefined): PickupQuery | null {
  const trimmed = (raw ?? '').trim();
  if (trimmed === '') return null;
  const digits = trimmed.replace(/\D/g, '').replace(/^00/, '');
  return {
    code: CODE_QUERY.test(trimmed) ? trimmed.toUpperCase() : null,
    name: foldText(trimmed),
    phoneDigits: PHONE_QUERY.test(trimmed) && digits.length >= MIN_PHONE_DIGITS ? digits : null,
  };
}

/**
 * Odpovídá objednávka dotazu? Stačí jedna shoda:
 * - kód: začíná dotazem bez ohledu na velikost písmen (`k7p2`, `k7`);
 * - jméno: obsahuje dotaz bez diakritiky a velikosti písmen (`novak` najde „Nováková“);
 * - telefon: číslice dotazu jsou v číslicích telefonu (`420XXXXXXXXX`), takže projde `777 123`,
 *   `+420 77`, `777.123` i `00420777123456`. Jen u dotazu z číslic a oddělovačů, s aspoň 3 číslicemi.
 */
export function matchesPickupQuery(order: Searchable, query: PickupQuery): boolean {
  if (query.code !== null && order.code.toUpperCase().startsWith(query.code)) return true;
  if (foldText(order.customerName).includes(query.name)) return true;
  if (query.phoneDigits !== null && order.phone.replace(/\D/g, '').includes(query.phoneDigits)) return true;
  return false;
}

export function filterOrders<T extends Searchable>(orders: readonly T[], raw: string): T[] {
  const query = parsePickupQuery(raw);
  return query ? orders.filter((o) => matchesPickupQuery(o, query)) : [...orders];
}

/**
 * Je dotaz jen česká předvolba (`420`, `+420`, `00420`, i s mezerami)? Hledání ho stejně jako API
 * bere jako část telefonu, a protože ji má každé číslo, vyhoví všem. Filtr se kvůli souladu
 * s API nemění, obrazovka jen ukáže nápovědu.
 */
export function isCountryPrefixOnly(raw: string): boolean {
  return /^(\+|00)?420$/.test(raw.replace(/\s+/g, ''));
}

/**
 * Objednávka, jejíž kód je celý dotaz (4 znaky, bez ohledu na velikost písmen), jinak null.
 * Kód je unikátní v rámci dne, takže je to nejvýš jedna objednávka. Rychlý výdej Enterem
 * se řídí jen tímhle: jméno nebo část telefonu může mít jedinou shodu náhodou.
 */
export function findByFullCode<T extends Pick<PickupOrderDto, 'code'>>(orders: readonly T[], raw: string): T | null {
  const q = raw.trim().toUpperCase();
  if (q.length !== CODE_LENGTH || !CODE_QUERY.test(q)) return null;
  return orders.find((o) => o.code.toUpperCase() === q) ?? null;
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
