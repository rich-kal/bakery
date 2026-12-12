import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AuthError, type AuthErrorBody } from '../auth/auth-error.js';
import { isDomainError } from '../domain/index.js';
import { isTransientDbError } from '../orders/order-error.filter.js';
import { PICKUP_ERROR_STATUS, type PickupErrorBody, type PickupErrorCode, PickupError } from './pickup-error.js';

const body = (
  code: PickupErrorCode,
  message: string,
  details?: Readonly<Record<string, unknown>>,
): PickupErrorBody => ({
  statusCode: PICKUP_ERROR_STATUS[code],
  code,
  message,
  ...(details ? { details } : {}),
});

/**
 * Převede chybu výdeje na `{ statusCode, code, message, details }`. `AuthError` (401/403)
 * propustí beze změny. Neočekávané chyby loguje jen jménem a kódem, bez zprávy: chyba z DB
 * může nést řádek objednávky se jménem a telefonem zákazníka.
 */
export function toPickupErrorBody(exception: unknown): { body: PickupErrorBody | AuthErrorBody; unexpected: boolean } {
  if (exception instanceof AuthError) {
    return { body: exception.getResponse() as AuthErrorBody, unexpected: false };
  }
  if (exception instanceof PickupError) {
    return { body: body(exception.code, exception.message, exception.details), unexpected: false };
  }
  if (isDomainError(exception)) {
    return exception.code === 'INVALID_TRANSITION'
      ? { body: body('INVALID_TRANSITION', exception.message, exception.details), unexpected: false }
      : { body: body('VALIDATION_ERROR', exception.message), unexpected: false };
  }
  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    if (status === HttpStatus.BAD_REQUEST) {
      const response = exception.getResponse();
      const raw =
        typeof response === 'object' && response !== null ? (response as { message?: unknown }).message : response;
      const messages = (Array.isArray(raw) ? raw : [raw]).filter((m): m is string => typeof m === 'string');
      return { body: body('VALIDATION_ERROR', 'Požadavek není vyplněný správně.', { messages }), unexpected: false };
    }
    if (status < 500) {
      return { body: { ...body('VALIDATION_ERROR', exception.message), statusCode: status }, unexpected: false };
    }
  }
  if (isTransientDbError(exception)) {
    return {
      body: body('TEMPORARILY_UNAVAILABLE', 'Databáze teď nestíhá odpovědět, zkuste to prosím za chvíli.'),
      unexpected: true,
    };
  }
  return { body: body('INTERNAL_ERROR', 'Něco se nepovedlo, zkuste to prosím znovu.'), unexpected: true };
}

@Catch()
export class PickupErrorFilter implements ExceptionFilter {
  constructor(@InjectPinoLogger(PickupErrorFilter.name) private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();
    const { body: payload, unexpected } = toPickupErrorBody(exception);
    if (unexpected) {
      const err = exception as { name?: unknown; code?: unknown };
      this.logger.error({ err: { name: err?.name, code: err?.code }, code: payload.code }, 'Výdej selhal');
    }
    res.status(payload.statusCode).json(payload);
  }
}
