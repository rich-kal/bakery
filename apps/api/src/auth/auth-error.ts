import { HttpException } from '@nestjs/common';

/**
 * Chyby přihlášení a autorizace. Tvar odpovědi je stejný jako u objednávek
 * (`{ statusCode, code, message }`), web se řídí kódem.
 */
export const AUTH_ERROR_STATUS = {
  /** Špatný e-mail nebo heslo (záměrně se nerozlišuje, který údaj je špatně). */
  INVALID_CREDENTIALS: 401,
  /** Chybí platné přihlášení (žádná cookie, neplatný nebo prošlý token, smazaný účet). */
  UNAUTHENTICATED: 401,
  /** Přihlášený uživatel nemá roli, kterou endpoint vyžaduje. */
  FORBIDDEN: 403,
  /** Neplatné tělo požadavku podle DTO (ValidationPipe); `details.messages` = seznam chyb. */
  VALIDATION_ERROR: 400,
  /** Víc pokusů o přihlášení z jedné IP, než dovoluje rate limit. */
  TOO_MANY_REQUESTS: 429,
  /** DB je přetížená nebo nedostupná; má smysl zkusit znovu. */
  TEMPORARILY_UNAVAILABLE: 503,
  /** Neočekávaná chyba serveru. */
  INTERNAL_ERROR: 500,
} as const;

export type AuthErrorCode = keyof typeof AUTH_ERROR_STATUS;

/** Všechny kódy chyb přihlášení (pro OpenAPI enum `AuthErrorCode`). */
export const AUTH_ERROR_CODES = Object.keys(AUTH_ERROR_STATUS) as AuthErrorCode[];

export interface AuthErrorBody {
  statusCode: number;
  code: AuthErrorCode;
  message: string;
  details?: Readonly<Record<string, unknown>>;
}

export const AUTH_ERROR_MESSAGES = {
  INVALID_CREDENTIALS: 'Nesprávný e-mail nebo heslo.',
  UNAUTHENTICATED: 'Přihlaste se prosím.',
  FORBIDDEN: 'K této akci nemáte oprávnění.',
} as const;

/**
 * HttpException s tělem `{ statusCode, code, message }`: výchozí filtr Nestu ho vrátí beze
 * změny, takže guard může házet tyto chyby na jakémkoli endpointu, i bez vlastního filtru.
 */
export class AuthError extends HttpException {
  constructor(
    readonly code: keyof typeof AUTH_ERROR_MESSAGES,
    message: string = AUTH_ERROR_MESSAGES[code],
  ) {
    const body: AuthErrorBody = { statusCode: AUTH_ERROR_STATUS[code], code, message };
    super(body, AUTH_ERROR_STATUS[code]);
  }
}
