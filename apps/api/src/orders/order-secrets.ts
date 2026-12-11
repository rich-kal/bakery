import { randomBytes, randomInt } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { generateCode } from '../domain/index.js';

/** Bajtů náhody v `cancelToken`: 32 B = 256 bitů, base64url = 43 znaků bez `=`. */
export const CANCEL_TOKEN_BYTES = 32;

/** Kryptograficky náhodné číslo z [0, 1) pro `generateCode` (místo `Math.random`). */
export function cryptoRandom(): number {
  return randomInt(0, 2 ** 48 - 1) / (2 ** 48 - 1);
}

/**
 * Náhodné hodnoty objednávky. Samostatný provider, aby šly v testech podstrčit
 * (kolize kódu rezervace) bez sahání na `crypto`.
 */
@Injectable()
export class OrderSecrets {
  /** Kód rezervace podle pravidla 6, např. `K7P2`. Unikátnost v rámci dne hlídá služba a DB. */
  reservationCode(): string {
    return generateCode(cryptoRandom);
  }

  /** Tajný token pro odkaz na zrušení: 256 bitů z CSPRNG, URL-safe (base64url). */
  cancelToken(): string {
    return randomBytes(CANCEL_TOKEN_BYTES).toString('base64url');
  }
}
