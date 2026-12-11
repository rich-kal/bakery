import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { isDomainError } from '../domain/index.js';
import { OrderError } from './order-error.js';

/**
 * Převede chyby objednávky na HTTP odpověď `{ statusCode, code, message, details }`.
 *
 * Neočekávané chyby loguje jen jménem a kódem, **bez zprávy**: chyba z DB (např. porušené
 * omezení) může ve zprávě nést celý řádek včetně jména a telefonu zákazníka.
 */
@Catch()
export class OrderErrorFilter implements ExceptionFilter {
  constructor(@InjectPinoLogger(OrderErrorFilter.name) private readonly logger: PinoLogger) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const res = host.switchToHttp().getResponse<Response>();

    if (exception instanceof OrderError) {
      res.status(exception.status).json({
        statusCode: exception.status,
        code: exception.code,
        message: exception.message,
        details: exception.details,
      });
      return;
    }
    if (isDomainError(exception) && exception.code === 'INVALID_ARGUMENT') {
      res.status(HttpStatus.BAD_REQUEST).json({ statusCode: 400, code: exception.code, message: exception.message });
      return;
    }
    if (exception instanceof HttpException) {
      // ValidationPipe (400), throttler (429) …: standardní tvar Nestu.
      const body = exception.getResponse();
      res
        .status(exception.getStatus())
        .json(typeof body === 'string' ? { statusCode: exception.getStatus(), message: body } : body);
      return;
    }

    const err = exception as { name?: unknown; code?: unknown };
    this.logger.error({ err: { name: err?.name, code: err?.code } }, 'Vytvoření objednávky selhalo');
    res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      statusCode: 500,
      code: 'INTERNAL_ERROR',
      message: 'Objednávku se nepodařilo uložit, zkuste to prosím znovu.',
    });
  }
}
