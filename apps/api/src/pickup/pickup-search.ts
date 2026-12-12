/**
 * Hledání objednávky u pultu (výdej): kód, část jména, část telefonu.
 *
 * Hledá se v aplikaci nad objednávkami jednoho dne, ne v SQL: den má desítky, nanejvýš pár set
 * objednávek a ty se načtou jedním dotazem přes index `(pickupDate, status)`. Hledání bez
 * diakritiky v Postgresu by potřebovalo rozšíření `unaccent` (instaluje ho superuživatel, na
 * produkci máme vlastní roli bez těchto práv) nebo uložený normalizovaný sloupec s migrací.
 * Obojí je zbytečné, dokud se hledá jen v rámci dne.
 */

/** Co z objednávky hledání potřebuje. `phone` je normalizovaný `+420XXXXXXXXX`. */
export interface SearchableOrder {
  code: string;
  customerName: string;
  phone: string;
}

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
 * - telefon: číslice dotazu jsou v čísle `420XXXXXXXXX`, takže projde `777 123`, `+420 777 123 456`
 *   i `00420777123456`. Jen u dotazu z číslic a oddělovačů, s aspoň 3 číslicemi (kód `K7P2`
 *   nehledá telefon s „72“).
 */
export function matchesPickupQuery(order: SearchableOrder, query: PickupQuery): boolean {
  if (query.code !== null && order.code.toUpperCase().startsWith(query.code)) return true;
  if (foldText(order.customerName).includes(query.name)) return true;
  if (query.phoneDigits !== null && order.phone.replace(/\D/g, '').includes(query.phoneDigits)) return true;
  return false;
}
