/**
 * Telefon zákazníka. Ukládá se normalizovaný ve tvaru `+420XXXXXXXXX`, aby šlo spolehlivě
 * hledat podle čísla (výdej, rychlá telefonická objednávka) bez ohledu na to, jak ho kdo napsal.
 *
 * Přijímáme jen česká čísla: 9 číslic, volitelně s předvolbou `+420`, `00420` nebo `420`.
 * Mezery, pomlčky, tečky, lomítka a závorky se ignorují. Česká čísla nezačínají 0 ani 1.
 */

const CZ_PREFIX = '+420';
const SEPARATORS = /[\s\-./()]/g;
const NATIONAL = /^[2-9]\d{8}$/;

/** Vrátí telefon ve tvaru `+420XXXXXXXXX`, nebo `null`, když nejde o platné české číslo. */
export function normalizePhone(input: string): string | null {
  const compact = input.replace(SEPARATORS, '');
  let national: string;
  if (compact.startsWith('+420')) national = compact.slice(4);
  else if (compact.startsWith('00420')) national = compact.slice(5);
  else if (compact.length === 12 && compact.startsWith('420')) national = compact.slice(3);
  else national = compact;
  return NATIONAL.test(national) ? CZ_PREFIX + national : null;
}

/** Formát pro zobrazení: `+420 777 123 456`. Očekává normalizované číslo, jiné vrátí beze změny. */
export function formatPhone(phone: string): string {
  const match = /^\+420(\d{3})(\d{3})(\d{3})$/.exec(phone);
  return match ? `${CZ_PREFIX} ${match[1]} ${match[2]} ${match[3]}` : phone;
}
