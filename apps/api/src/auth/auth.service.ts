import { randomBytes } from 'node:crypto';
import { Injectable, type OnModuleInit } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from 'argon2';
import { PrismaService } from '../prisma/prisma.service.js';
import { AuthError } from './auth-error.js';
import type { AuthUser, SessionPayload } from './auth-user.js';

/**
 * Ověření e-mailu a hesla. Neznámý e-mail i špatné heslo dopadnou stejně (401
 * `INVALID_CREDENTIALS`) a trvají stejně dlouho: u neznámého e-mailu se heslo ověří proti
 * falešnému hashi se stejnými parametry argon2 (výchozí argon2id, jako v seedu), takže
 * podle doby odezvy nejde zjistit, které účty existují.
 */
@Injectable()
export class AuthService implements OnModuleInit {
  private dummyHash?: Promise<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
  ) {}

  /** Falešný hash se spočítá hned při startu, aby ani první pokus nebyl pomalejší. */
  onModuleInit(): void {
    this.fakeHash().catch(() => {
      this.dummyHash = undefined;
    });
  }

  async login(email: string, password: string): Promise<{ user: AuthUser; token: string }> {
    const user = await this.prisma.user.findUnique({ where: { email: normalizeEmail(email) } });
    const ok = await verifyPassword(user?.passwordHash ?? (await this.fakeHash()), password);
    if (!user || !ok) throw new AuthError('INVALID_CREDENTIALS');

    const payload: SessionPayload = { sub: user.id };
    const token = await this.jwt.signAsync(payload);
    return { user: { id: user.id, name: user.name, email: user.email, role: user.role }, token };
  }

  /** Hash náhodného hesla, spočítaný jednou za běh procesu. */
  private fakeHash(): Promise<string> {
    this.dummyHash ??= hash(randomBytes(32).toString('hex'));
    return this.dummyHash;
  }
}

/** E-mail se porovnává bez mezer okolo a bez ohledu na velikost písmen (seed ukládá malými). */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Poškozený hash v DB (argon2 vyhodí výjimku) = neplatné heslo, ne 500. */
async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}
