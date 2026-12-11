import { normalizePhone } from '../common/phone.js';
import { isProductAvailable } from '../domain/availability.js';
import { cutoffInstant } from '../domain/cutoff.js';
import type { OrderStatus } from '../domain/order-status.js';
import { generateCode } from '../domain/reservation-code.js';
import { addDays, type CalendarDate, isoWeekday, pragueDate, pragueInstant } from '../domain/time.js';
import { mulberry32, Rng } from './random.js';

/**
 * Demo data pekárny (CLAUDE.md sekce 8) jako čistá funkce: bez DB, bez hodin.
 * Vstupem je okamžik `now` a seed náhody, takže stejné „dnes“ dá vždy stejná data
 * (kromě `cancelToken`, ten doplní zápis do DB z `crypto`, viz seed.ts).
 *
 * Data dodržují stejná pravidla jako objednávka přes API:
 * - výrobky jen v den, kdy se pečou, objednávky jen v otevřený den, který není zavřený (pravidlo 3);
 * - součet kusů výrobku na den (všechny objednávky kromě zrušených) nepřekročí `dailyLimit` (pravidlo 2);
 * - kódy rezervace z `generateCode`, unikátní v rámci dne (pravidlo 6);
 * - telefony normalizované `+420XXXXXXXXX`, ceny v haléřích z ceníku (pravidlo 7).
 */

export const DEMO_SEED = 20261211;
/** Kolik dní historie (zpět od dneška). */
export const HISTORY_DAYS = 28;
/** Na kolik nejbližších otevřených dnů po dnešku jsou objednávky dopředu (zítra, pozítří). */
export const FUTURE_OPEN_DAYS = 2;

export type ProductKey =
  | 'chleb-kminovy'
  | 'chleb-zitny'
  | 'chleb-kvaskovy'
  | 'rohlik'
  | 'kaiserka'
  | 'houska'
  | 'vanocka'
  | 'kolac-tvarohovy'
  | 'kolac-makovy'
  | 'buchta';

export interface DemoProduct {
  key: ProductKey;
  name: string;
  description: string;
  priceHalere: number;
  unit: string;
  bakeDays: number[];
  dailyLimit: number | null;
  bufferPcs: number;
  bufferPct: number;
  active: boolean;
  sortOrder: number;
}

export interface DemoSettings {
  cutoffTime: string;
  daysAhead: number;
  pickupSlots: string[];
  openDays: number[];
  closingTime: string;
  bakeryName: string;
  phone: string;
  address: string;
}

export interface DemoClosedDay {
  date: CalendarDate;
  reason: string;
}

export interface DemoCustomer {
  name: string;
  phone: string;
  email: string | null;
  /** Stálý zákazník objednává častěji. */
  regular: boolean;
  /** Starší zákazníci spíš volají. */
  prefersPhone: boolean;
}

export interface DemoOrderItem {
  product: ProductKey;
  quantity: number;
  priceHalere: number;
}

export interface DemoOrder {
  code: string;
  pickupDate: CalendarDate;
  pickupSlot: string;
  customerName: string;
  phone: string;
  email: string | null;
  note: string | null;
  status: OrderStatus;
  source: 'WEB' | 'PHONE' | 'COUNTER';
  createdAt: Date;
  pickedUpAt: Date | null;
  items: DemoOrderItem[];
}

export interface DemoData {
  today: CalendarDate;
  settings: DemoSettings;
  closedDays: DemoClosedDay[];
  products: DemoProduct[];
  orders: DemoOrder[];
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6];

export const DEMO_SETTINGS: DemoSettings = {
  cutoffTime: '14:00',
  daysAhead: 7,
  pickupSlots: ['06:30-09:00', '09:00-12:00', '14:00-17:00'],
  openDays: WEEKDAYS,
  closingTime: '17:00',
  bakeryName: 'Pekárna U Zlatého klasu',
  phone: '+420541000123',
  address: 'Pekařská 12, 602 00 Brno',
};

/** Popularita v objednávkách a obvyklé množství. */
interface ProductDemand {
  weight: number;
  min: number;
  max: number;
}

const PRODUCTS: (DemoProduct & { demand: ProductDemand })[] = [
  {
    key: 'chleb-kminovy',
    name: 'Chléb kmínový 1 kg',
    description: 'Pšenično-žitný chléb s kmínem, klasika ke každému dni.',
    priceHalere: 5900,
    unit: 'ks',
    bakeDays: WEEKDAYS,
    dailyLimit: null,
    bufferPcs: 5,
    bufferPct: 0,
    active: true,
    sortOrder: 10,
    demand: { weight: 30, min: 1, max: 2 },
  },
  {
    key: 'chleb-zitny',
    name: 'Chléb žitný 750 g',
    description: 'Tmavý žitný chléb na kvasu, vydrží několik dní.',
    priceHalere: 5400,
    unit: 'ks',
    bakeDays: WEEKDAYS,
    dailyLimit: null,
    bufferPcs: 2,
    bufferPct: 0.1,
    active: true,
    sortOrder: 20,
    demand: { weight: 14, min: 1, max: 1 },
  },
  {
    key: 'chleb-kvaskovy',
    name: 'Kváskový chléb 900 g',
    description: 'Dlouze vedený kváskový chléb s křupavou kůrkou. Pečeme jen v omezeném množství.',
    priceHalere: 8900,
    unit: 'ks',
    bakeDays: [2, 3, 4, 5, 6],
    dailyLimit: 12,
    bufferPcs: 2,
    bufferPct: 0,
    active: true,
    sortOrder: 30,
    demand: { weight: 16, min: 1, max: 2 },
  },
  {
    key: 'rohlik',
    name: 'Rohlík',
    description: 'Tukový rohlík 43 g.',
    priceHalere: 400,
    unit: 'ks',
    bakeDays: WEEKDAYS,
    dailyLimit: null,
    bufferPcs: 20,
    bufferPct: 0.15,
    active: true,
    sortOrder: 40,
    demand: { weight: 40, min: 4, max: 12 },
  },
  {
    key: 'kaiserka',
    name: 'Kaiserka',
    description: 'Křupavá bulka se sezamem.',
    priceHalere: 700,
    unit: 'ks',
    bakeDays: WEEKDAYS,
    dailyLimit: null,
    bufferPcs: 0,
    bufferPct: 0.1,
    active: true,
    sortOrder: 50,
    demand: { weight: 14, min: 2, max: 6 },
  },
  {
    key: 'houska',
    name: 'Houska',
    description: 'Pletená houska s mákem.',
    priceHalere: 600,
    unit: 'ks',
    bakeDays: WEEKDAYS,
    dailyLimit: null,
    bufferPcs: 10,
    bufferPct: 0,
    active: true,
    sortOrder: 60,
    demand: { weight: 16, min: 2, max: 6 },
  },
  {
    key: 'vanocka',
    name: 'Vánočka 400 g',
    description: 'Máslová vánočka s rozinkami a mandlemi. Jen v pátek a v sobotu.',
    priceHalere: 8900,
    unit: 'ks',
    bakeDays: [5, 6],
    dailyLimit: 10,
    bufferPcs: 2,
    bufferPct: 0,
    active: true,
    sortOrder: 70,
    demand: { weight: 18, min: 1, max: 2 },
  },
  {
    key: 'kolac-tvarohovy',
    name: 'Koláč tvarohový',
    description: 'Kynutý koláč s tvarohem a rozinkami.',
    priceHalere: 1800,
    unit: 'ks',
    bakeDays: WEEKDAYS,
    dailyLimit: 40,
    bufferPcs: 0,
    bufferPct: 0.1,
    active: true,
    sortOrder: 80,
    demand: { weight: 14, min: 2, max: 6 },
  },
  {
    key: 'kolac-makovy',
    name: 'Koláč makový',
    description: 'Kynutý koláč s makovou náplní.',
    priceHalere: 1800,
    unit: 'ks',
    bakeDays: WEEKDAYS,
    dailyLimit: 40,
    bufferPcs: 0,
    bufferPct: 0.1,
    active: true,
    sortOrder: 90,
    demand: { weight: 12, min: 2, max: 6 },
  },
  {
    key: 'buchta',
    name: 'Buchta povidlová',
    description: 'Pečená buchta se švestkovými povidly.',
    priceHalere: 2200,
    unit: 'ks',
    bakeDays: [3, 5, 6],
    dailyLimit: 30,
    bufferPcs: 4,
    bufferPct: 0,
    active: true,
    sortOrder: 100,
    demand: { weight: 10, min: 2, max: 4 },
  },
];

/** Kolik objednávek přibližně přijde na den v týdnu (víc v pátek a sobotu). */
const ORDERS_PER_WEEKDAY: Record<number, number> = { 1: 16, 2: 14, 3: 17, 4: 18, 5: 28, 6: 36, 7: 0 };
/** Výdejní okna: ráno nejvíc. */
const SLOT_WEIGHTS = [5, 3, 2];
const CANCELLED_SHARE = 0.03;
const NO_SHOW_SHARE = 0.075;

const NOTES = ['Chleba prosím nakrájet.', 'Přijde vyzvednout manžel.', 'Rohlíky prosím do papírového sáčku.'];

const MALE_NAMES = ['Jan', 'Petr', 'Josef', 'Pavel', 'Jiří', 'Martin', 'Tomáš', 'Jaroslav', 'Miroslav', 'Karel'];
const FEMALE_NAMES = ['Jana', 'Marie', 'Eva', 'Hana', 'Anna', 'Lenka', 'Kateřina', 'Věra', 'Lucie', 'Alena'];
const SURNAMES: [string, string][] = [
  ['Novák', 'Nováková'],
  ['Svoboda', 'Svobodová'],
  ['Novotný', 'Novotná'],
  ['Dvořák', 'Dvořáková'],
  ['Černý', 'Černá'],
  ['Procházka', 'Procházková'],
  ['Kučera', 'Kučerová'],
  ['Veselý', 'Veselá'],
  ['Horák', 'Horáková'],
  ['Němec', 'Němcová'],
  ['Marek', 'Marková'],
  ['Pospíšil', 'Pospíšilová'],
  ['Hájek', 'Hájková'],
  ['Jelínek', 'Jelínková'],
  ['Král', 'Králová'],
];
const CUSTOMER_COUNT = 70;
const REGULAR_COUNT = 20;

/** Datum Velikonoční neděle (gregoriánský kalendář, anonymní algoritmus). */
function easterSunday(year: number): CalendarDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}` as CalendarDate;
}

/** Státní svátky ČR v roce `year` (pekárna má zavřeno). */
export function czechHolidays(year: number): DemoClosedDay[] {
  const fixed: [string, string][] = [
    ['01-01', 'Nový rok'],
    ['05-01', 'Svátek práce'],
    ['05-08', 'Den vítězství'],
    ['07-05', 'Cyril a Metoděj'],
    ['07-06', 'Mistr Jan Hus'],
    ['09-28', 'Den české státnosti'],
    ['10-28', 'Vznik Československa'],
    ['11-17', 'Den boje za svobodu a demokracii'],
    ['12-24', 'Štědrý den'],
    ['12-25', '1. svátek vánoční'],
    ['12-26', '2. svátek vánoční'],
  ];
  const easter = easterSunday(year);
  return [
    ...fixed.map(([md, reason]) => ({ date: `${year}-${md}` as CalendarDate, reason })),
    { date: addDays(easter, -2), reason: 'Velký pátek' },
    { date: addDays(easter, 1), reason: 'Velikonoční pondělí' },
  ].sort((x, y) => x.date.localeCompare(y.date));
}

function asciiSlug(value: string): string {
  return value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

function buildCustomers(rng: Rng): DemoCustomer[] {
  const customers: DemoCustomer[] = [];
  const usedPhones = new Set<string>();
  const usedNames = new Set<string>();
  while (customers.length < CUSTOMER_COUNT) {
    const female = rng.chance(0.6);
    const first = rng.pick(female ? FEMALE_NAMES : MALE_NAMES);
    const surname = rng.pick(SURNAMES)[female ? 1 : 0];
    const name = `${first} ${surname}`;
    if (usedNames.has(name)) continue;
    const phone = normalizePhone(`${rng.pick(['6', '7'])}${rng.int(0, 99_999_999).toString().padStart(8, '0')}`);
    if (!phone || usedPhones.has(phone)) continue;
    usedNames.add(name);
    usedPhones.add(phone);
    const index = customers.length;
    customers.push({
      name,
      phone,
      email: rng.chance(0.45) ? `${asciiSlug(first)}.${asciiSlug(surname)}@example.com` : null,
      regular: index < REGULAR_COUNT,
      prefersPhone: rng.chance(0.3),
    });
  }
  return customers;
}

function slotBounds(date: CalendarDate, slot: string): [Date, Date] {
  const [from, to] = slot.split('-') as [string, string];
  return [pragueInstant(date, from), pragueInstant(date, to)];
}

function between(rng: Rng, from: Date, to: Date): Date {
  const span = Math.max(0, to.getTime() - from.getTime());
  // Na celé minuty, ať časy vypadají jako lidské.
  const minutes = Math.floor((rng.next() * span) / 60_000);
  return new Date(from.getTime() + minutes * 60_000);
}

/** Kdy objednávka vznikla: web do uzávěrky, telefon i chvíli po ní, pult při předchozí návštěvě. */
function createdAtFor(rng: Rng, date: CalendarDate, source: DemoOrder['source'], now: Date): Date {
  const cutoff = cutoffInstant(date, DEMO_SETTINGS.cutoffTime);
  let at: Date;
  if (source === 'WEB') {
    at = between(rng, pragueInstant(addDays(date, -6), '07:00'), new Date(cutoff.getTime() - 60_000));
  } else if (source === 'PHONE') {
    at = between(rng, pragueInstant(addDays(date, -5), '07:00'), pragueInstant(addDays(date, -1), '17:00'));
  } else {
    at = between(rng, pragueInstant(addDays(date, -4), '07:00'), pragueInstant(addDays(date, -1), '17:00'));
  }
  // Nic nevzniklo v budoucnosti (objednávky na dnešek a zítřek při seedu brzy ráno).
  return at.getTime() <= now.getTime() ? at : new Date(now.getTime() - rng.int(1, 120) * 60_000);
}

function orderSource(rng: Rng, customer: DemoCustomer): DemoOrder['source'] {
  if (rng.chance(0.12)) return 'COUNTER';
  return customer.prefersPhone ? 'PHONE' : rng.chance(0.08) ? 'PHONE' : 'WEB';
}

/**
 * Objednávky jednoho dne. `kind` určuje stavy: minulost (vyzvednuto / nevyzvednuto / zrušeno),
 * dnešek a budoucnost (nové, výjimečně zrušené).
 */
function buildDay(
  rng: Rng,
  date: CalendarDate,
  kind: 'past' | 'upcoming',
  customers: DemoCustomer[],
  now: Date,
): DemoOrder[] {
  const weekday = isoWeekday(date);
  const base = ORDERS_PER_WEEKDAY[weekday] ?? 0;
  const count = Math.round(base * (0.85 + rng.next() * 0.3));
  const available = PRODUCTS.filter((product) => isProductAvailable(product, date));
  const used = new Map<ProductKey, number>();
  const codes = new Set<string>();
  const customersToday = new Set<string>();
  const orders: DemoOrder[] = [];

  for (let attempt = 0; orders.length < count && attempt < count * 5; attempt++) {
    const customer = rng.weighted(customers, (c) => (c.regular ? 6 : 1));
    if (customersToday.has(customer.phone)) continue;

    const items: DemoOrderItem[] = [];
    const wanted = rng.weighted([1, 2, 3, 4], (n) => [4, 4, 2, 1][n - 1] ?? 0);
    const chosen = new Set<ProductKey>();
    for (let i = 0; i < wanted; i++) {
      const product = rng.weighted(available, (p) => (chosen.has(p.key) ? 0 : p.demand.weight));
      chosen.add(product.key);
      let quantity = rng.int(product.demand.min, product.demand.max);
      // Pravidlo 2: do limitu se počítá každá objednávka dne, i ta, která pak skončí jako zrušená.
      if (product.dailyLimit !== null) {
        quantity = Math.min(quantity, product.dailyLimit - (used.get(product.key) ?? 0));
      }
      if (quantity <= 0) continue;
      used.set(product.key, (used.get(product.key) ?? 0) + quantity);
      items.push({ product: product.key, quantity, priceHalere: product.priceHalere });
    }
    if (items.length === 0) continue;

    let code = generateCode(rng.next);
    while (codes.has(code)) code = generateCode(rng.next);
    codes.add(code);
    customersToday.add(customer.phone);

    const source = orderSource(rng, customer);
    const pickupSlot = rng.weighted(DEMO_SETTINGS.pickupSlots, (slot) => {
      return SLOT_WEIGHTS[DEMO_SETTINGS.pickupSlots.indexOf(slot)] ?? 1;
    });
    orders.push({
      code,
      pickupDate: date,
      pickupSlot,
      customerName: customer.name,
      phone: customer.phone,
      // Personál e-mail po telefonu obvykle nezjišťuje.
      email: source === 'WEB' ? customer.email : null,
      note: rng.chance(0.06) ? rng.pick(NOTES) : null,
      status: 'NEW',
      source,
      createdAt: createdAtFor(rng, date, source, now),
      pickedUpAt: null,
      items,
    });
  }

  // Stavy: pevný podíl zrušených a nevyzvednutých na den, ať je výsledek stabilní.
  const shuffled = rng.shuffle(orders);
  const cancelled = Math.round(orders.length * CANCELLED_SHARE);
  const noShow = kind === 'past' ? Math.round((orders.length - cancelled) * NO_SHOW_SHARE) : 0;
  shuffled.forEach((order, index) => {
    if (index < cancelled) order.status = 'CANCELLED';
    else if (index < cancelled + noShow) order.status = 'NO_SHOW';
    else if (kind === 'past') {
      order.status = 'PICKED_UP';
      const [from, to] = slotBounds(date, order.pickupSlot);
      order.pickedUpAt = between(rng, from, to);
    }
  });

  return orders.sort((x, y) => x.pickupSlot.localeCompare(y.pickupSlot) || x.code.localeCompare(y.code));
}

/**
 * Sestaví demo data relativně k `now` (dnešek v Europe/Prague): 4 týdny historie, dnešek
 * a nejbližší dva otevřené dny po něm. Stejné `now` a `seed` → stejná data.
 */
export function buildDemoData(now: Date, seed: number = DEMO_SEED): DemoData {
  const rng = new Rng(mulberry32(seed));
  const today = pragueDate(now);
  const customers = buildCustomers(rng);

  const year = Number(today.slice(0, 4));
  const firstDay = addDays(today, -HISTORY_DAYS);
  const horizon = addDays(today, 365);
  const closedDays = [year - 1, year, year + 1]
    .flatMap(czechHolidays)
    .filter((day) => day.date >= firstDay && day.date <= horizon);
  const closed = new Set(closedDays.map((day) => day.date));
  const isOpen = (date: CalendarDate) => DEMO_SETTINGS.openDays.includes(isoWeekday(date)) && !closed.has(date);

  const orders: DemoOrder[] = [];
  for (let date = firstDay; date < today; date = addDays(date, 1)) {
    if (isOpen(date)) orders.push(...buildDay(rng, date, 'past', customers, now));
  }
  if (isOpen(today)) orders.push(...buildDay(rng, today, 'upcoming', customers, now));
  let upcoming = 0;
  for (let date = addDays(today, 1); upcoming < FUTURE_OPEN_DAYS; date = addDays(date, 1)) {
    if (!isOpen(date)) continue;
    orders.push(...buildDay(rng, date, 'upcoming', customers, now));
    upcoming += 1;
  }

  const products = PRODUCTS.map(({ demand: _demand, ...product }) => ({ ...product, bakeDays: [...product.bakeDays] }));
  const settings = {
    ...DEMO_SETTINGS,
    pickupSlots: [...DEMO_SETTINGS.pickupSlots],
    openDays: [...DEMO_SETTINGS.openDays],
  };
  return { today, settings, closedDays, products, orders };
}
