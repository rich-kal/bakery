import { type CanActivate, type ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Role } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AUTH_COOKIE } from './auth-cookie.js';
import { AuthError } from './auth-error.js';
import { AUTH_USER_SELECT, type AuthenticatedRequest, type SessionPayload } from './auth-user.js';
import { IS_PUBLIC_KEY, ROLES_KEY } from './decorators.js';

/**
 * Globální guard (APP_GUARD): každý endpoint vyžaduje přihlášení, pokud není `@Public()`.
 * Ověří JWT z httpOnly cookie, načte uživatele z DB (smazaný účet = odhlášený, role platí
 * aktuální) a zkontroluje `@Roles(...)`. Neplatný, prošlý nebo podvržený token = 401.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) return true;

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token: unknown = req.cookies?.[AUTH_COOKIE];
    if (typeof token !== 'string' || token === '') throw new AuthError('UNAUTHENTICATED');

    let payload: SessionPayload;
    try {
      payload = await this.jwt.verifyAsync<SessionPayload>(token);
    } catch {
      throw new AuthError('UNAUTHENTICATED');
    }
    if (typeof payload.sub !== 'string') throw new AuthError('UNAUTHENTICATED');

    const user = await this.prisma.user.findUnique({ where: { id: payload.sub }, select: AUTH_USER_SELECT });
    if (!user) throw new AuthError('UNAUTHENTICATED');
    req.user = user;

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, targets);
    if (roles && roles.length > 0 && !roles.includes(user.role)) throw new AuthError('FORBIDDEN');
    return true;
  }
}
