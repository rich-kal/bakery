import { normalizePhone } from '../common/phone.js';
import {
  type Actor,
  type CalendarDate,
  checkDayOrderable,
  findPickupSlot,
  isDomainError,
  isProductAvailable,
  parseCalendarDate,
} from '../domain/index.js';
import { OrderError } from './order-error.js';
import type { OrderingSettingsSnapshot } from './ordering-settings.js';

/** Nejvýš kusů jednoho výrobku v jedné objednávce (větší odběr = domluva po telefonu). */
export const MAX_QUANTITY = 50;
/** Nejvýš různých výrobků v jedné objednávce (ochrana proti obřím požadavkům). */
export const MAX_ITEMS = 30;

export interface NewOrderItem {
  productId: string;
  quantity: number;
}

/** Vstup pro vytvoření objednávky, ať přijde z webu (zákazník) nebo od personálu (Fáze 4). */
export interface NewOrder {
  /** `YYYY-MM-DD`, den vyzvednutí v Europe/Prague. */
  pickupDate: string;
  /** Výdejní okno `HH:MM-HH:MM`, musí být v nastavení. */
  pickupSlot: string;
  items: readonly NewOrderItem[];
  customerName: string;
  /** Telefon v libovolném běžném zápisu, uloží se normalizovaný `+420XXXXXXXXX`. */
  phone: string;
  email?: string | null;
  note?: string | null;
}

/** Vstup po normalizaci a kontrolách, které nepotřebují DB. */
export interface PreparedOrder {
  pickupDate: CalendarDate;
  pickupSlot: string;
  /** Seřazené podle `productId` (stabilní pořadí položek; zámky si řadí `lockCapacity` podle klíče). */
  items: NewOrderItem[];
  customerName: string;
  phone: string;
  email: string | null;
  note: string | null;
}

const blankToNull = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/**
 * Normalizuje vstup a ověří, co jde bez DB: datum, telefon, položky (aspoň jedna, 1–50 kusů,
 * žádný výrobek dvakrát). Web to hlídá i DTO validací; tady je to kvůli dalším vstupům
 * (objednávka personálu), aby pravidla platila všude stejně.
 */
export function prepareOrder(input: NewOrder): PreparedOrder {
  let pickupDate: CalendarDate;
  try {
    pickupDate = parseCalendarDate(input.pickupDate);
  } catch (error) {
    if (isDomainError(error)) throw new OrderError('INVALID_DATE', 'Neplatné datum vyzvednutí.');
    throw error;
  }

  const phone = normalizePhone(input.phone);
  if (!phone) throw new OrderError('INVALID_PHONE', 'Telefon musí být české číslo, např. 777 123 456.');

  if (input.items.length === 0) throw new OrderError('NO_ITEMS', 'Objednávka musí mít aspoň jednu položku.');
  const seen = new Set<string>();
  for (const item of input.items) {
    if (seen.has(item.productId)) {
      throw new OrderError('DUPLICATE_PRODUCT', 'Výrobek je v objednávce dvakrát.', { productId: item.productId });
    }
    seen.add(item.productId);
    if (!Number.isSafeInteger(item.quantity) || item.quantity < 1 || item.quantity > MAX_QUANTITY) {
      throw new OrderError('INVALID_QUANTITY', `Počet kusů musí být 1–${MAX_QUANTITY}.`, {
        productId: item.productId,
      });
    }
  }

  return {
    pickupDate,
    pickupSlot: input.pickupSlot,
    items: input.items
      .map(({ productId, quantity }) => ({ productId, quantity }))
      .sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0)),
    customerName: input.customerName.trim(),
    phone,
    email: blankToNull(input.email)?.toLowerCase() ?? null,
    note: blankToNull(input.note),
  };
}

/**
 * Pravidla 1 a 3 pro den: výdejní okno existuje a den jde objednat (otevřeno, nezavřeno,
 * v rozsahu dnů, zákazník před uzávěrkou; personál i po uzávěrce a na dnešek).
 */
export function assertDayOrderable(
  order: Pick<PreparedOrder, 'pickupDate' | 'pickupSlot'>,
  settings: OrderingSettingsSnapshot,
  now: Date,
  actor: Actor,
): void {
  if (!findPickupSlot(settings.pickupSlots, order.pickupSlot)) {
    throw new OrderError('UNKNOWN_SLOT', 'Toto výdejní okno pekárna nenabízí.', { pickupSlot: order.pickupSlot });
  }
  const day = checkDayOrderable(order.pickupDate, settings.rules, settings.closedDays, now, actor);
  if (!day.orderable) {
    throw new OrderError('DAY_NOT_ORDERABLE', 'Na tento den už objednat nejde.', { reason: day.reason });
  }
}

/** Pravidlo 3 pro výrobky: každý existuje, je aktivní a ten den se peče. */
export function assertProductsAvailable<P extends { id: string; active: boolean; bakeDays: readonly number[] }>(
  productIds: readonly string[],
  products: readonly P[],
  date: CalendarDate,
): Map<string, P> {
  const byId = new Map(products.map((p) => [p.id, p]));
  for (const productId of productIds) {
    const product = byId.get(productId);
    if (!product || !isProductAvailable(product, date)) {
      throw new OrderError('PRODUCT_NOT_AVAILABLE', 'Výrobek tento den není k dispozici.', { productId });
    }
  }
  return byId;
}
