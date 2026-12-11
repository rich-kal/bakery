import type { INestApplication } from '@nestjs/common';
import { AUTH_COOKIE } from '../auth/auth-cookie.js';
import { DocumentBuilder, SwaggerModule, type OpenAPIObject } from '@nestjs/swagger';

/**
 * OpenAPI dokument API. Jediný zdroj pro Swagger UI (`/api/docs`) i pro commitnutý
 * `libs/api-client/openapi.json`, ze kterého se generuje klient pro web.
 * Musí být deterministický (žádné časy ani náhodné hodnoty), jinak CI hlásí drift.
 */
export function createOpenApiDocument(app: INestApplication): OpenAPIObject {
  return SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Pekárna API')
      .setDescription('Rezervace pečiva a plán výroby')
      .setVersion('0.1.0')
      // Přihlášení personálu: httpOnly cookie s JWT (`POST /api/auth/login`).
      .addCookieAuth(AUTH_COOKIE, { type: 'apiKey', in: 'cookie', name: AUTH_COOKIE }, AUTH_COOKIE)
      .build(),
  );
}

/** Dokument jako JSON pro commit: odsazení 2 mezery, nový řádek na konci (stabilní diff). */
export function serializeOpenApiDocument(app: INestApplication): string {
  return `${JSON.stringify(createOpenApiDocument(app), null, 2)}\n`;
}
