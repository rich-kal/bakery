import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Role } from '../generated/prisma/enums.js';
import type { AuthenticatedRequest, AuthUser } from './auth-user.js';

export const IS_PUBLIC_KEY = 'auth:isPublic';
export const ROLES_KEY = 'auth:roles';

/**
 * Endpoint (nebo celý controller) přístupný bez přihlášení. Výchozí stav všech endpointů je
 * „vyžaduje přihlášení“ (globální `AuthGuard`), veřejné se musí označit výslovně.
 * Veřejné jsou: `/api/public/**`, `/api/health`, `/api/ready`, `/api/auth/login|logout`
 * (`/api/docs*` servíruje Swagger mimo routy Nestu, guard se ho netýká).
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Endpoint jen pro uvedené role, např. `@Roles('OWNER')`. Bez dekorátoru stačí jakýkoli
 * přihlášený uživatel. Jiná role → 403 `FORBIDDEN`, nepřihlášený → 401 `UNAUTHENTICATED`.
 */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

/** Přihlášený uživatel (nastaví ho `AuthGuard`); jen na neveřejných endpointech. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser => ctx.switchToHttp().getRequest<AuthenticatedRequest>().user,
);
