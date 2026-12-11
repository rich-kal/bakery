import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Zápisy (POST/PUT/PATCH/DELETE) přijímají jen JSON. Požadavek s jiným `Content-Type`
 * (formulář `application/x-www-form-urlencoded`, `multipart/form-data`, `text/plain`) skončí
 * 415 dřív, než se dostane ke guardům a controllerům, takže se nic nevykoná.
 *
 * Proč: HTML formulář z cizí stránky (i ze sesterské subdomény, kde `SameSite` nechrání)
 * umí poslat jen tyhle typy; JSON z cizího originu vyžaduje CORS preflight. Zápis bez těla
 * a bez `Content-Type` (např. Angular `post(url, null)`, logout) projde.
 */
export function jsonOnlyWrites(req: Request, res: Response, next: NextFunction): void {
  const contentType = req.headers['content-type'];
  if (SAFE_METHODS.has(req.method) || contentType === undefined || isJson(contentType)) {
    next();
    return;
  }
  res.status(415).json({
    statusCode: 415,
    code: 'UNSUPPORTED_MEDIA_TYPE',
    message: 'Požadavek musí mít tělo ve formátu JSON (Content-Type: application/json).',
  });
}

function isJson(contentType: string): boolean {
  return contentType.split(';')[0]!.trim().toLowerCase() === 'application/json';
}
