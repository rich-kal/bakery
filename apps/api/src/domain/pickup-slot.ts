import { DomainError } from './errors.js';
import { parseTimeOfDay } from './time.js';

/**
 * Výdejní okno pekárny. V nastavení (`Settings.pickupSlots`) i v objednávce (`Order.pickupSlot`)
 * je uložené jako řetězec `HH:MM-HH:MM` (např. `06:30-09:00`); ten je zároveň jeho `id`.
 * Toto je jediné místo, které tvar okna zná: čte ho veřejné API (`/api/public/bakery`)
 * i validace objednávky.
 */
export interface PickupSlot {
  /** Stabilní identifikátor = hodnota z nastavení, `HH:MM-HH:MM`. Posílá se jako `pickupSlot`. */
  id: string;
  /** Začátek `HH:MM`. */
  from: string;
  /** Konec `HH:MM`. */
  to: string;
  /** Pro zákazníka: „6:30–9:00“ (bez úvodní nuly u hodiny, pomlčka en dash). */
  label: string;
}

const SLOT_RE = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/;

const minutesOfDay = (time: string): number => {
  const { hours, minutes } = parseTimeOfDay(time);
  return hours * 60 + minutes;
};

const displayTime = (time: string): string => {
  const { hours, minutes } = parseTimeOfDay(time);
  return `${hours}:${String(minutes).padStart(2, '0')}`;
};

/** Rozloží okno `HH:MM-HH:MM`. Začátek musí být před koncem; jinak `INVALID_ARGUMENT`. */
export function parsePickupSlot(value: string): PickupSlot {
  const match = SLOT_RE.exec(value);
  const invalid = () =>
    new DomainError('INVALID_ARGUMENT', `Neplatné výdejní okno „${value}“, očekávám HH:MM-HH:MM.`, { value });
  if (!match) throw invalid();
  const [, from, to] = match as unknown as [string, string, string];
  let start: number;
  let end: number;
  try {
    start = minutesOfDay(from);
    end = minutesOfDay(to);
  } catch {
    throw invalid();
  }
  if (start >= end) throw invalid();
  return { id: value, from, to, label: `${displayTime(from)}–${displayTime(to)}` };
}

/**
 * Okna z nastavení: platná, bez duplicit, seřazená podle začátku (pak konce). Neplatné
 * hodnoty vynechá (zákazník je nemůže vybrat ani poslat), aby jedna chyba v nastavení
 * neshodila formulář; vrací je zvlášť, aby je volající mohl zalogovat.
 */
export function parsePickupSlots(values: readonly string[]): { slots: PickupSlot[]; invalid: string[] } {
  const slots = new Map<string, PickupSlot>();
  const invalid: string[] = [];
  for (const value of values) {
    try {
      const slot = parsePickupSlot(value);
      slots.set(slot.id, slot);
    } catch (error) {
      if (!(error instanceof DomainError)) throw error;
      invalid.push(value);
    }
  }
  const sorted = [...slots.values()].sort(
    (a, b) => minutesOfDay(a.from) - minutesOfDay(b.from) || minutesOfDay(a.to) - minutesOfDay(b.to),
  );
  return { slots: sorted, invalid };
}

/** Okno `id`, pokud ho pekárna nabízí (je v nastavení a je platné); jinak `null`. */
export function findPickupSlot(configured: readonly string[], id: string): PickupSlot | null {
  return parsePickupSlots(configured).slots.find((slot) => slot.id === id) ?? null;
}
