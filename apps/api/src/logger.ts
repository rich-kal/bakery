import { randomUUID } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { DestinationStream } from 'pino';
import type { Params } from 'nestjs-pino';
import type { Options } from 'pino-http';

export const REQUEST_ID_HEADER = 'x-request-id';

// Převezmeme jen rozumné ID (žádné řídicí znaky ani obří hodnoty do logu).
const VALID_REQUEST_ID = /^[\w.:-]{1,128}$/;

/** Korelační ID: z hlavičky `x-request-id`, jinak nové UUID. Vrací se i v hlavičce odpovědi. */
export function requestId(req: IncomingMessage, res: ServerResponse): string {
  const incoming = req.headers[REQUEST_ID_HEADER];
  const id = typeof incoming === 'string' && VALID_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  res.setHeader(REQUEST_ID_HEADER, id);
  return id;
}

/**
 * Nastavení nestjs-pino: JSON v produkci, čitelný výstup lokálně.
 * Korelační ID je v `req.id` každého logu požadavku, tajné hlavičky se skrývají.
 * `destination` slouží testům k zachycení logu.
 */
export function loggerParams(options: { production: boolean; destination?: DestinationStream }): Params {
  const pinoOptions: Options = {
    level: process.env['LOG_LEVEL'] ?? 'info',
    genReqId: requestId,
    redact: {
      paths: ['req.headers.authorization', 'req.headers.cookie'],
      censor: '[skryto]',
    },
    // Z odpovědi stačí status; hlavičky (helmet) by jen zahlcovaly log.
    serializers: { res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }) },
    customLogLevel: (_req, res, err) =>
      err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    transport:
      options.production || options.destination
        ? undefined
        : { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss.l' } },
  };
  return { pinoHttp: options.destination ? [pinoOptions, options.destination] : pinoOptions };
}
