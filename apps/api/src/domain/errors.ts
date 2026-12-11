/**
 * Doménové chyby. Každá nese strojově čitelný `code`, podle kterého je API převede
 * na srozumitelnou odpověď 4xx (filtr výjimek přijde s API endpointy).
 */
export type DomainErrorCode =
  /** Neplatný vstup doménové funkce (datum, čas, záporný počet kusů …). */
  | 'INVALID_ARGUMENT'
  /** Nepovolený přechod stavu objednávky. */
  | 'INVALID_TRANSITION'
  /** Objednávka by překročila denní limit výrobku. */
  | 'CAPACITY_EXCEEDED';

export class DomainError extends Error {
  override readonly name = 'DomainError';

  constructor(
    readonly code: DomainErrorCode,
    message: string,
    readonly details?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
  }
}

export function isDomainError(error: unknown): error is DomainError {
  return error instanceof DomainError;
}
