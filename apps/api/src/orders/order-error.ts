/**
 * Kódy chyb veřejného API (vznikly u objednávky, používá je i katalog a informace o pekárně).
 * Proč objednávku nejde vytvořit. Kód je strojově čitelný (web podle něj ukáže hlášku),
 * `status` určuje HTTP odpověď: 400 = špatný vstup, 409 = vstup je v pořádku, ale stav
 * pekárny ho nedovolí (den, dostupnost, kapacita), 429 = rate limit, 503 = pekárna není
 * nastavená nebo je DB dočasně nedostupná, 500 = neočekávaná chyba.
 *
 * `INVALID_QUANTITY` a `NO_ITEMS` z webu nepřijdou (zachytí je dřív DTO jako `VALIDATION_ERROR`);
 * hlídá je služba pro ostatní vstupy (objednávka personálu).
 */
export const ORDER_ERROR_STATUS = {
  /** Telefon není platné české číslo. */
  INVALID_PHONE: 400,
  /** Den vyzvednutí není platné datum `YYYY-MM-DD`. */
  INVALID_DATE: 400,
  /** Stejný výrobek je v objednávce dvakrát. */
  DUPLICATE_PRODUCT: 400,
  /** Počet kusů mimo 1–50 (hlídá i DTO; služba to kontroluje i pro jiné vstupy než web). */
  INVALID_QUANTITY: 400,
  /** Objednávka nemá žádnou položku. */
  NO_ITEMS: 400,
  /** Výdejní okno není v nastavení pekárny. */
  UNKNOWN_SLOT: 400,
  /** Den nejde objednat (zavřeno, po uzávěrce, moc brzy/daleko); `details.reason`. */
  DAY_NOT_ORDERABLE: 409,
  /** Výrobek neexistuje, není aktivní nebo se ten den nepeče; `details.productId`. */
  PRODUCT_NOT_AVAILABLE: 409,
  /** Výrobku už nezbývá dost kusů; `details.productId`, `productName`, `remaining`, `requested`. */
  CAPACITY_EXCEEDED: 409,
  /** Neplatné tělo požadavku podle DTO (ValidationPipe); `details.messages` = seznam chyb. */
  VALIDATION_ERROR: 400,
  /** Víc objednávek z jedné IP, než dovoluje rate limit. */
  TOO_MANY_REQUESTS: 429,
  /** Chybí řádek `Settings`. */
  BAKERY_NOT_CONFIGURED: 503,
  /** DB je přetížená nebo nedostupná (timeout transakce, čekání na spojení); má smysl zkusit znovu. */
  TEMPORARILY_UNAVAILABLE: 503,
  /** Neočekávaná chyba serveru. */
  INTERNAL_ERROR: 500,
} as const;

/** Hláška pro zákazníka, když pekárna ještě nemá nastavení (sdílí ji všechny veřejné endpointy). */
export const BAKERY_NOT_CONFIGURED_MESSAGE = 'Pekárna zatím nepřijímá objednávky.';

export type OrderErrorCode = keyof typeof ORDER_ERROR_STATUS;

/** Všechny kódy chyb objednávky (pro OpenAPI enum `OrderErrorCode`). */
export const ORDER_ERROR_CODES = Object.keys(ORDER_ERROR_STATUS) as OrderErrorCode[];

export class OrderError extends Error {
  override readonly name = 'OrderError';

  constructor(
    readonly code: OrderErrorCode,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
  }

  get status(): number {
    return ORDER_ERROR_STATUS[this.code];
  }
}
