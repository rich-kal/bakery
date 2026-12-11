import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AuthError, type AuthErrorBody } from '../auth/auth-error.js';
import { isDomainError } from '../domain/index.js';
import { Prisma } from '../generated/prisma/client.js';
import { ORDER_ERROR_STATUS, OrderError, type OrderErrorCode } from './order-error.js';

/**
 * Kódy Prismy, které znamenají „DB teď nestíhá nebo není dostupná“, ne chybu v datech:
 * P2024 čekání na spojení z poolu, P2028 transakce (nezačala včas / vypršel timeout),
 * P1001/P1002/P1008/P1017 nedostupný nebo odpojený server. Zákazník má zkusit znovu → 503.
 */
const TRANSIENT_PRISMA_CODES = new Set(['P2024', 'P2028', 'P1001', 'P1002', 'P1008', 'P1017']);

export function isTransientDbError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) return true;
  return error instanceof Prisma.PrismaClientKnownRequestError && TRANSIENT_PRISMA_CODES.has(error.code);
}

/** Tělo chybové odpovědi veřejného API (OpenAPI `OrderErrorDto`). */
export interface OrderErrorBody {
  statusCode: number;
  code: OrderErrorCode;
  message: string;
  details?: Readonly<Record<string, unknown>>;
}

const body = (code: OrderErrorCode, message: string, details?: Readonly<Record<string, unknown>>): OrderErrorBody => ({
  statusCode: ORDER_ERROR_STATUS[code],
  code,
  message,
  ...(details ? { details } : {}),
});

/**
 * Převede jakoukoli chybu veřejného endpointu (objednávky, katalog, informace o pekárně) na
 * `{ statusCode, code, message, details }`, aby web mohl spoléhat na jeden tvar a kód
 * (i u validace DTO a rate limitu). Obecné hlášky jsou proto neutrální, ne „objednávka …“.
 * Chyby přihlášení (`AuthError`: `UNAUTHENTICATED`, `FORBIDDEN`) propustí beze změny.
 *
 * Neočekávané chyby loguje jen jménem a kódem, **bez zprávy**: chyba z DB (např. porušené
 * omezení) může ve zprávě nést celý řádek včetně jména a telefonu zákazníka.
 */
export function toOrderErrorBody(exception: unknown): { body: OrderErrorBody | AuthErrorBody; unexpected: boolean } {
  // Nepřihlášený / bez role (AuthGuard na neveřejném controlleru s tímto filtrem): beze změny 401/403.
  if (exception instanceof AuthError) {
    return { body: exception.getResponse() as AuthErrorBody, unexpected: false };
  }
  if (exception instanceof OrderError) {
    return { body: body(exception.code, exception.message, exception.details), unexpected: false };
  }
  if (isDomainError(exception) && exception.code === 'INVALID_ARGUMENT') {
    return { body: body('VALIDATION_ERROR', exception.message), unexpected: false };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    if (status === HttpStatus.BAD_REQUEST) {
      // ValidationPipe: { message: string[] } (nebo jeden řetězec u nečitelného JSONu).
      const response = exception.getResponse();
      const raw =
        typeof response === 'object' && response !== null ? (response as { message?: unknown }).message : response;
      const messages = (Array.isArray(raw) ? raw : [raw]).filter((m): m is string => typeof m === 'string');
      return {
        body: body('VALIDATION_ERROR', 'Požadavek není vyplněný správně.', { messages }),
        unexpected: false,
      };
    }
    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      return {
        body: body('TOO_MANY_REQUESTS', 'Příliš mnoho objednávek najednou, zkuste to prosím za minutu.'),
        unexpected: false,
      };
    }
    if (status < 500) {
      // Jiná 4xx z Nestu (na této routě nečekaná): zachová status, kód obecný.
      return { body: { ...body('VALIDATION_ERROR', exception.message), statusCode: status }, unexpected: false };
    }
  }
  if (isTransientDbError(exception)) {
    return {
      body: body('TEMPORARILY_UNAVAILABLE', 'Pekárna teď nestíhá odpovědět, zkuste to prosím za chvíli.'),
      unexpected: true,
    };
  }
  return {
    body: body('INTERNAL_ERROR', 'Něco se nepovedlo, zkuste to prosím znovu.'),
    unexpected: true,
  };
}

@Catch()
export class OrderErrorFilter implements ExceptionFilter {
  constructor(@InjectPinoLogger(OrderErrorFilter.name) private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { body: payload, unexpected } = toOrderErrorBody(exception);
    if (unexpected) {
      const err = exception as { name?: unknown; code?: unknown };
      this.logger.error({ err: { name: err?.name, code: err?.code }, code: payload.code }, 'Veřejný endpoint selhal');
    }
    res.status(payload.statusCode).json(payload);
  }
}
