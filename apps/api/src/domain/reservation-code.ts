import { DomainError } from './errors.js';

/**
 * Abeceda kódu rezervace (pravidlo 6). Kód se diktuje do telefonu, čte z displeje
 * a z papírku u pultu, často staršími lidmi. Proto z každé dvojice, kterou lze
 * splést očima, zůstává jen jeden znak:
 *
 * - `0 O Q` → vypuštěné všechny tři (nula, O a Q se v ručním písmu i na displeji pletou).
 * - `1 I L` → vypuštěné všechny tři (jednička, velké I a malé l).
 * - `5 S`, `2 Z`, `8 B`, `6 G` → zůstává číslice, písmeno je vypuštěné.
 *
 * Zbývá 26 znaků, 26^4 = 456 976 kombinací na den: při stovkách objednávek denně je
 * kolize vzácná a unikátnost v rámci dne stejně hlídá DB (`@@unique([pickupDate, code])`).
 */
export const CODE_ALPHABET = '23456789ACDEFHJKMNPRTUVWXY';
export const CODE_LENGTH = 4;

const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`);

/**
 * Vygeneruje kód rezervace, např. `K7P2`. `random` vrací číslo z intervalu [0, 1)
 * (rozhraní `Math.random`); je injektovaná, aby šly testy dělat deterministicky.
 */
export function generateCode(random: () => number): string {
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i++) {
    const r = random();
    if (!(r >= 0 && r < 1)) {
      throw new DomainError('INVALID_ARGUMENT', `random() musí vracet číslo z [0, 1), vrátila ${r}.`, { value: r });
    }
    code += CODE_ALPHABET.charAt(Math.floor(r * CODE_ALPHABET.length));
  }
  return code;
}

/** Má řetězec tvar kódu rezervace? (Pro vyhledávání u výdeje.) */
export function isReservationCode(value: string): boolean {
  return CODE_RE.test(value);
}
