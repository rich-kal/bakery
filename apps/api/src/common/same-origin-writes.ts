import type { NextFunction, Request, RequestHandler, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Ochrana proti CSRF: zápis (POST/PUT/PATCH/DELETE) z prohlížeče musí přijít z vlastního webu.
 *
 * Proč: přihlašovací cookie má `SameSite=Strict`, ale „site“ je `berich.cz`, takže stránka na
 * sesterské subdoméně (`*.berich.cz`) je pro prohlížeč same-site a cookie personálu přibalí.
 * `jsonOnlyWrites` zastaví formuláře s tělem, jenže zápis **bez těla** (`POST …/picked-up`,
 * `…/undo`) jde poslat i bez `Content-Type` jako „simple request“, bez CORS preflightu.
 *
 * Rozhoduje prohlížeč, ne klient aplikace (hlavičky `Sec-Fetch-Site` a `Origin` stránka
 * nastavit nesmí):
 * 1. `Sec-Fetch-Site: same-origin` (nebo `none`, akce uživatele) → projde.
 * 2. Jinak, když je `Origin`: musí být vlastní origin požadavku (`protokol://host`, za Apache
 *    s `ProxyPreserveHost` a `X-Forwarded-Proto`) nebo v `CORS_ORIGINS` (lokálně Angular dev server).
 * 3. `same-site` / `cross-site` bez `Origin`, nebo `Origin: null` → 403.
 * 4. Bez `Sec-Fetch-Site` i bez `Origin` → projde: neposílá ho prohlížeč (curl, testy, server),
 *    a ten cizí cookie personálu nemá. Moderní prohlížeče posílají `Origin` u každého POST.
 *
 * Platí pro všechny zápisy, i veřejné: vlastní web je jediný legitimní volající a jedna
 * globální kontrola nejde u nového endpointu zapomenout.
 */
export function sameOriginWrites(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req: Request, res: Response, next: NextFunction): void => {
    if (SAFE_METHODS.has(req.method) || isSameOriginRequest(req, allowed)) {
      next();
      return;
    }
    res.status(403).json({
      statusCode: 403,
      code: 'CROSS_SITE_REQUEST',
      message: 'Požadavek nepřišel z webu pekárny.',
    });
  };
}

function header(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return typeof value === 'string' ? value : undefined;
}

function isSameOriginRequest(req: Request, allowed: ReadonlySet<string>): boolean {
  const site = header(req, 'sec-fetch-site');
  if (site === 'same-origin' || site === 'none') return true;

  const origin = header(req, 'origin');
  if (origin === undefined) return site === undefined;
  if (origin === 'null') return false;
  // `req.protocol` bere X-Forwarded-Proto jen od důvěryhodné proxy (trust proxy = loopback).
  return origin === `${req.protocol}://${req.get('host')}` || allowed.has(origin);
}
