/**
 * Kódy chyb výdeje (`/api/pickup`). Tvar odpovědi je stejný jako u objednávek a přihlášení
 * (`{ statusCode, code, message, details }`); 401/403 vrací `AuthGuard` jako `AuthErrorDto`.
 */
export const PICKUP_ERROR_STATUS = {
  /** Neplatný dotaz (datum, příliš dlouhé hledání); `details.messages`. */
  VALIDATION_ERROR: 400,
  /** Objednávka s tímto ID neexistuje. */
  ORDER_NOT_FOUND: 404,
  /**
   * Stav objednávky změnu nedovolí (vyzvednout zrušenou / nevyzvednutou, vrátit vyzvednutí
   * jiný den); `details.from`, `details.to`, u vrácení `details.reason` (NOT_PICKED_UP, NOT_SAME_DAY).
   */
  INVALID_TRANSITION: 409,
  /** DB je přetížená nebo nedostupná; má smysl zkusit znovu. */
  TEMPORARILY_UNAVAILABLE: 503,
  /** Neočekávaná chyba serveru. */
  INTERNAL_ERROR: 500,
} as const;

export type PickupErrorCode = keyof typeof PICKUP_ERROR_STATUS;

export const PICKUP_ERROR_CODES = Object.keys(PICKUP_ERROR_STATUS) as PickupErrorCode[];

export interface PickupErrorBody {
  statusCode: number;
  code: PickupErrorCode;
  message: string;
  details?: Readonly<Record<string, unknown>>;
}

export class PickupError extends Error {
  override readonly name = 'PickupError';

  constructor(
    readonly code: PickupErrorCode,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
  }
}
