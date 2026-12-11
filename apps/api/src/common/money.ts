/**
 * Peníze v haléřích (`int`). Nikdy nepočítáme s korunami jako s `float`: 0,1 + 0,2 ≠ 0,3.
 * Koruny jsou jen vstup od člověka (`parseCzk`) a výstup pro člověka (`formatCzk`).
 */

/** Částka v haléřích (celé číslo, 100 haléřů = 1 Kč). */
export type Halere = number;

/** Je hodnota bezpečné celé číslo haléřů? (`allowNegative` pro rozdíly, ceny jsou vždy >= 0.) */
export function isHalere(value: unknown, allowNegative = false): value is Halere {
  return Number.isSafeInteger(value) && (allowNegative || (value as number) >= 0);
}

function assertHalere(value: number, allowNegative = false): void {
  if (!isHalere(value, allowNegative)) {
    throw new RangeError(`Neplatná částka v haléřích: ${value}`);
  }
}

/** Cena položky: jednotková cena × počet kusů. */
export function lineTotal(unitPrice: Halere, quantity: number): Halere {
  assertHalere(unitPrice);
  if (!Number.isSafeInteger(quantity) || quantity < 0) {
    throw new RangeError(`Neplatný počet kusů: ${quantity}`);
  }
  const total = unitPrice * quantity;
  assertHalere(total);
  return total;
}

/** Součet částek. */
export function sumHalere(amounts: Iterable<Halere>): Halere {
  let total = 0;
  for (const amount of amounts) {
    assertHalere(amount, true);
    total += amount;
  }
  assertHalere(total, true);
  return total;
}

const CZK_INPUT = /^(-)?(\d+)(?:[,.](\d{1,2}))?$/;

/**
 * Převede částku v korunách napsanou člověkem na haléře, bez `float`:
 * `"12"`, `"12,5"`, `"12,50"`, `"12.50"`, `"1 250,00"`, `"12,50 Kč"`. Neplatný vstup vrátí `null`.
 */
export function parseCzk(input: string): Halere | null {
  const compact = input
    .replace(/\s/g, '') // \s zahrnuje i nezlomitelnou mezeru
    .replace(/(Kč|,-)$/i, '');
  const match = CZK_INPUT.exec(compact);
  if (!match) return null;
  const [, minus, crowns, fraction = ''] = match;
  const halere = Number(crowns) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(halere)) return null;
  return minus && halere !== 0 ? -halere : halere;
}

/** Nezlomitelná mezera (U+00A0). */
const NBSP = String.fromCharCode(0xa0);
const thousands = (digits: string): string => digits.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);

/**
 * Formát pro zobrazení: `12,50 Kč`, `1 250,00 Kč` (oddělovače jsou nezlomitelné mezery,
 * aby se částka nezalomila na dva řádky). Počítá jen s celými čísly, bez `Intl` a `float`.
 */
export function formatCzk(amount: Halere): string {
  assertHalere(amount, true);
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  const crowns = Math.trunc(abs / 100);
  const fraction = String(abs % 100).padStart(2, '0');
  return `${sign}${thousands(String(crowns))},${fraction}${NBSP}Kč`;
}
