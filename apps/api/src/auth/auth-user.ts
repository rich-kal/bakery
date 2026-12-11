import type { Request } from 'express';
import type { Role } from '../generated/prisma/enums.js';

/** Přihlášený uživatel, jak ho vidí API (bez hashe hesla). */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: Role;
}

export type AuthenticatedRequest = Request & { user: AuthUser };

/** Sloupce uživatele, které se smí načíst do požadavku (nikdy `passwordHash`). */
export const AUTH_USER_SELECT = { id: true, name: true, email: true, role: true } as const;

/** Obsah JWT: jen ID uživatele; jméno a roli guard čte z DB (změna role nebo smazání platí hned). */
export interface SessionPayload {
  sub: string;
}
