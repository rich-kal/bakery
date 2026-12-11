import type { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash } from 'argon2';
import type { Role } from '../src/generated/prisma/enums.js';
import { AUTH_COOKIE } from '../src/auth/auth-cookie.js';

export interface TestUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  password: string;
  passwordHash: string;
}

/** Testovací uživatel s argon2 hashem (výchozí parametry jako seed). */
export async function makeUser(role: Role, overrides: Partial<Omit<TestUser, 'passwordHash'>> = {}): Promise<TestUser> {
  const password = overrides.password ?? `heslo-${role.toLowerCase()}-${Math.random().toString(36).slice(2)}`;
  return {
    id: overrides.id ?? `user-${role.toLowerCase()}`,
    email: overrides.email ?? `${role.toLowerCase()}@test.pekarna.cz`,
    name: overrides.name ?? (role === 'OWNER' ? 'Majitel Test' : 'Prodavačka Test'),
    role,
    password,
    passwordHash: await hash(password),
  };
}

/**
 * Náhrada `prisma.user.findUnique` nad seznamem uživatelů (podle `id` nebo `email`),
 * pro testy bez DB. Vrací jen sloupce ze `select`, jako Prisma.
 */
export function fakeUserTable(users: TestUser[]) {
  return {
    findUnique: async ({
      where,
      select,
    }: {
      where: { id?: string; email?: string };
      select?: Record<string, boolean>;
    }) => {
      const user = users.find((u) => (where.id !== undefined ? u.id === where.id : u.email === where.email));
      if (!user) return null;
      const { password: _password, ...row } = user;
      return select ? Object.fromEntries(Object.keys(select).map((key) => [key, row[key as keyof typeof row]])) : row;
    },
  };
}

/** Hodnota přihlašovací cookie z odpovědi (`Set-Cookie`), nebo undefined. */
export function sessionCookie(setCookie: string[] | string | undefined): string | undefined {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const line = list.find((c) => c.startsWith(`${AUTH_COOKIE}=`));
  return line?.split(';')[0]?.slice(AUTH_COOKIE.length + 1);
}

/** Hlavička `Cookie` s přihlašovacím tokenem. */
export const cookieHeader = (token: string) => `${AUTH_COOKIE}=${token}`;

/**
 * Cookie přihlášeného uživatele bez volání loginu (bez argon2 a throttleru): podepíše JWT
 * stejným `JwtService` jako aplikace. Uživatel s tímto `id` musí existovat (v DB nebo
 * v podstrčené `prisma.user.findUnique`), guard ho načítá při každém požadavku.
 */
export function authCookieFor(app: INestApplication, userId: string): string {
  return cookieHeader(app.get(JwtService).sign({ sub: userId }));
}
