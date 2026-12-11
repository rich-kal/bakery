import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isTransientDbError } from '../orders/order-error.filter.js';
import { AUTH_ERROR_STATUS, type AuthErrorBody, type AuthErrorCode, AuthError } from './auth-error.js';

const body = (code: AuthErrorCode, message: string, details?: Readonly<Record<string, unknown>>): AuthErrorBody => ({
  statusCode: AUTH_ERROR_STATUS[code],
  code,
  message,
  ...(details ? { details } : {}),
});

/**
 * Převede chybu endpointů přihlášení na `{ statusCode, code, message, details }` (stejně jako
 * objednávky). Neočekávané chyby se logují jen jménem a kódem: zpráva ani tělo požadavku
 * (heslo) se do logu nedostanou.
 */
export function toAuthErrorBody(exception: unknown): { body: AuthErrorBody; unexpected: boolean } {
  if (exception instanceof AuthError) {
    return { body: exception.getResponse() as AuthErrorBody, unexpected: false };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    if (status === HttpStatus.BAD_REQUEST) {
      const response = exception.getResponse();
      const raw =
        typeof response === 'object' && response !== null ? (response as { message?: unknown }).message : response;
      const messages = (Array.isArray(raw) ? raw : [raw]).filter((m): m is string => typeof m === 'string');
      return { body: body('VALIDATION_ERROR', 'Vyplňte e-mail a heslo.', { messages }), unexpected: false };
    }
    if (status === HttpStatus.TOO_MANY_REQUESTS) {
      return {
        body: body('TOO_MANY_REQUESTS', 'Příliš mnoho pokusů o přihlášení, zkuste to prosím za minutu.'),
        unexpected: false,
      };
    }
    if (status < 500) {
      return { body: { ...body('VALIDATION_ERROR', exception.message), statusCode: status }, unexpected: false };
    }
  }
  if (isTransientDbError(exception)) {
    return {
      body: body('TEMPORARILY_UNAVAILABLE', 'Přihlášení teď nefunguje, zkuste to prosím za chvíli.'),
      unexpected: true,
    };
  }
  return { body: body('INTERNAL_ERROR', 'Přihlášení se nepodařilo, zkuste to prosím znovu.'), unexpected: true };
}

@Catch()
export class AuthErrorFilter implements ExceptionFilter {
  constructor(@InjectPinoLogger(AuthErrorFilter.name) private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { body: payload, unexpected } = toAuthErrorBody(exception);
    if (unexpected) {
      const err = exception as { name?: unknown; code?: unknown };
      this.logger.error({ err: { name: err?.name, code: err?.code }, code: payload.code }, 'Přihlášení selhalo');
    }
    res.status(payload.statusCode).json(payload);
  }
}
