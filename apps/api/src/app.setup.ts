import { INestApplication, ValidationPipe } from '@nestjs/common';
import { SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { AppConfig } from './config.js';
import { createOpenApiDocument } from './openapi/openapi.js';

export const API_PREFIX = 'api';

/**
 * Komu věřit hlavičku `X-Forwarded-For`: jen proxy na loopbacku (Apache na stejném serveru).
 * `req.ip` je pak skutečná IP klienta (podle toho počítá throttler), ale jen pokud požadavek
 * přišel přes lokální proxy. Klient, který si `X-Forwarded-For` podvrhne, tím nic nezíská:
 * Express bere adresu, kterou připsala až důvěryhodná proxy (první nedůvěryhodnou zprava).
 */
export const TRUST_PROXY = 'loopback';

/**
 * Společné nastavení aplikace pro main.ts i testy, aby testy ověřovaly to, co běží v produkci:
 * prefix `/api`, validace, bezpečnostní hlavičky, CORS a OpenAPI dokumentace.
 */
export function configureApp(app: INestApplication, config: Pick<AppConfig, 'corsOrigins'>): void {
  app.setGlobalPrefix(API_PREFIX);
  app.getHttpAdapter().getInstance().set('trust proxy', TRUST_PROXY);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.use(helmet());
  // Čte přihlašovací cookie (`req.cookies`) pro AuthGuard; cookie nejsou podepsané, token je JWT.
  app.use(cookieParser());
  // Jen vlastní domény z CORS_ORIGINS; prázdný seznam = žádné cross-origin požadavky.
  app.enableCors({
    origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
    credentials: true,
  });

  const document = createOpenApiDocument(app);
  // UI na /api/docs, JSON na /api/docs-json (zdroj pro generovaného klienta).
  SwaggerModule.setup(`${API_PREFIX}/docs`, app, document, {
    jsonDocumentUrl: `${API_PREFIX}/docs-json`,
  });
}
