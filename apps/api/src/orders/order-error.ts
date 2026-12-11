/**
 * Proč objednávku nejde vytvořit. Kód je strojově čitelný (web podle něj ukáže hlášku),
 * `status` určuje HTTP odpověď: 400 = špatný vstup, 409 = vstup je v pořádku, ale stav
 * pekárny ho nedovolí (den, dostupnost, kapacita), 503 = pekárna není nastavená.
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
  /** Chybí řádek `Settings`. */
  BAKERY_NOT_CONFIGURED: 503,
} as const;

export type OrderErrorCode = keyof typeof ORDER_ERROR_STATUS;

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
