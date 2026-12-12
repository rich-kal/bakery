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

/** Parametry dotazu, jejichž hodnota v logu zůstává (data a stavy, nic o zákazníkovi). */
const LOGGED_QUERY_PARAMS = new Set(['date', 'from', 'to', 'status']);
const HIDDEN = '[skryto]';

/**
 * Skryje hodnoty parametrů dotazu mimo `LOGGED_QUERY_PARAMS`: hledání u výdeje
 * (`/api/pickup?q=novak`) nese jméno nebo telefon zákazníka a osobní údaje do logu nepatří.
 * Jména parametrů zůstanou, aby log ukázal, že se hledalo.
 */
export function redactUrl(url: string): string {
  const start = url.indexOf('?');
  if (start === -1) return url;
  const params = new URLSearchParams(url.slice(start + 1));
  const kept = [...params].map(
    ([key, value]) => `${encodeURIComponent(key)}=${LOGGED_QUERY_PARAMS.has(key) ? encodeURIComponent(value) : HIDDEN}`,
  );
  return `${url.slice(0, start)}?${kept.join('&')}`;
}

function redactQuery(query: unknown): unknown {
  if (typeof query !== 'object' || query === null) return query;
  return Object.fromEntries(
    Object.entries(query).map(([key, value]) => [key, LOGGED_QUERY_PARAMS.has(key) ? value : HIDDEN]),
  );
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
      // Referer = celá URL stránky webu: může nést hledané jméno/telefon (výdej) nebo token storna v cestě.
      paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers.referer'],
      censor: '[skryto]',
    },
    // Z odpovědi stačí status; hlavičky (helmet) by jen zahlcovaly log.
    serializers: {
      // pino-http předá už serializovaný požadavek (url = originalUrl včetně dotazu).
      req: (req: { url?: string; query?: unknown }) => ({
        ...req,
        url: typeof req.url === 'string' ? redactUrl(req.url) : req.url,
        query: redactQuery(req.query),
      }),
      res: (res: { statusCode: number }) => ({ statusCode: res.statusCode }),
    },
    customLogLevel: (_req, res, err) =>
      err || res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info',
    transport:
      options.production || options.destination
        ? undefined
        : { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss.l' } },
  };
  return { pinoHttp: options.destination ? [pinoOptions, options.destination] : pinoOptions };
}
