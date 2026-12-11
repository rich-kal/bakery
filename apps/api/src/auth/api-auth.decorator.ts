import { applyDecorators } from '@nestjs/common';
import { ApiCookieAuth, ApiForbiddenResponse, ApiUnauthorizedResponse } from '@nestjs/swagger';
import { AUTH_COOKIE } from './auth-cookie.js';
import { AuthErrorDto } from './auth.dto.js';

/**
 * OpenAPI pro neveřejný endpoint nebo controller: cookie auth a odpovědi 401/403 s `AuthErrorDto`.
 * Samotnou kontrolu dělá globální `AuthGuard` (a `@Roles`), tohle je jen dokumentace.
 */
export const ApiAuth = () =>
  applyDecorators(
    ApiCookieAuth(AUTH_COOKIE),
    ApiUnauthorizedResponse({ type: AuthErrorDto, description: 'Nepřihlášený (UNAUTHENTICATED).' }),
    ApiForbiddenResponse({ type: AuthErrorDto, description: 'Přihlášený bez potřebné role (FORBIDDEN).' }),
  );
