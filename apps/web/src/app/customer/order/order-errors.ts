import { HttpErrorResponse } from '@angular/common/http';
import type { OrderErrorCode, OrderErrorDto } from '@pekarna/api-client';

/** Co má stránka po chybě udělat kromě zobrazení hlášky. */
/** `reloadCatalog` = znovu načíst nabídku dne, `reloadDays` = znovu načíst dny a výdejní okna. */
export type ErrorFollowUp = 'none' | 'reloadCatalog' | 'reloadDays';

export interface OrderFailure {
  /** Hláška pro zákazníka, česky, bez technických detailů. */
  message: string;
  /** Pole formuláře, ke kterému chyba patří (zobrazí se u něj). */
  field?: 'phone';
  followUp: ErrorFollowUp;
}

function isOrderErrorDto(value: unknown): value is OrderErrorDto {
  return typeof value === 'object' && value !== null && typeof (value as { code?: unknown }).code === 'string';
}

function detail<T extends string | number>(dto: OrderErrorDto, key: string, type: 'string' | 'number'): T | undefined {
  const value = dto.details?.[key];
  return typeof value === type ? (value as T) : undefined;
}

/** Kapacita: „Rohlík: zbývá už jen 2 ks.“ / „Vánočka: už je vyprodáno.“ (bez skloňování názvu) */
function capacityMessage(dto: OrderErrorDto): string {
  const name = detail<string>(dto, 'productName', 'string');
  const remaining = detail<number>(dto, 'remaining', 'number');
  const fix = 'Počet jsme upravili, zkontrolujte prosím objednávku a odešlete ji znovu.';
  if (!name || remaining === undefined) return `Některého pečiva už nezbývá dost kusů. ${fix}`;
  if (remaining <= 0) return `${name}: už je vyprodáno. ${fix}`;
  return `${name}: zbývá už jen ${remaining} ks. ${fix}`;
}

/**
 * Převede chybu z `createPublicOrder` na českou hlášku podle `code` (tvar `OrderErrorDto`).
 * Neznámou chybu nebo výpadek sítě ukáže jako obecnou s telefonem na pekárnu.
 */
export function describeOrderError(error: unknown, bakeryPhone: string | null): OrderFailure {
  const callUs = bakeryPhone ? ` Nebo nám zavolejte na ${bakeryPhone}.` : '';
  const generic: OrderFailure = {
    message: `Objednávku se teď nepodařilo odeslat. Zkuste to prosím znovu za chvíli.${callUs}`,
    followUp: 'none',
  };
  const dto = error instanceof HttpErrorResponse ? error.error : undefined;
  if (!isOrderErrorDto(dto)) return generic;

  const code: OrderErrorCode = dto.code;
  switch (code) {
    case 'CAPACITY_EXCEEDED':
      return { message: capacityMessage(dto), followUp: 'reloadCatalog' };
    case 'PRODUCT_NOT_AVAILABLE':
      return {
        message:
          'Některé pečivo už na vybraný den není k dispozici. Nabídku jsme obnovili, zkontrolujte prosím objednávku.',
        followUp: 'reloadCatalog',
      };
    case 'DAY_NOT_ORDERABLE':
      return {
        message: 'Na vybraný den už objednat nejde (uzávěrka nebo zavřeno). Vyberte prosím jiný den.',
        followUp: 'reloadDays',
      };
    case 'INVALID_PHONE':
      return {
        message: 'Telefonní číslo není správně. Zadejte české číslo, např. 777 123 456.',
        field: 'phone',
        followUp: 'none',
      };
    case 'UNKNOWN_SLOT':
      return {
        message: 'Vybraný čas vyzvednutí už pekárna nenabízí. Vyberte prosím jiný.',
        followUp: 'reloadDays',
      };
    case 'VALIDATION_ERROR':
    case 'INVALID_DATE':
    case 'DUPLICATE_PRODUCT':
    case 'INVALID_QUANTITY':
    case 'NO_ITEMS':
      return { message: 'Objednávka není vyplněná správně. Zkontrolujte prosím údaje.', followUp: 'none' };
    case 'TOO_MANY_REQUESTS':
      return {
        message: 'Odeslali jste příliš mnoho objednávek najednou. Zkuste to prosím za minutu.',
        followUp: 'none',
      };
    case 'TEMPORARILY_UNAVAILABLE':
      return {
        message: `Systém je teď přetížený. Zkuste prosím objednávku odeslat znovu za chvíli.${callUs}`,
        followUp: 'none',
      };
    case 'BAKERY_NOT_CONFIGURED':
      return { message: `Pekárna zatím nepřijímá objednávky přes web.${callUs}`, followUp: 'none' };
    case 'INTERNAL_ERROR':
      return generic;
  }
}
