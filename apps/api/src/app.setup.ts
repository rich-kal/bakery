import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import type { AppConfig } from './config.js';

export const API_PREFIX = 'api';

/**
 * Společné nastavení aplikace pro main.ts i testy, aby testy ověřovaly to, co běží v produkci:
 * prefix `/api`, validace, bezpečnostní hlavičky, CORS a OpenAPI dokumentace.
 */
export function configureApp(app: INestApplication, config: Pick<AppConfig, 'corsOrigins'>): void {
  app.setGlobalPrefix(API_PREFIX);
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );
  app.use(helmet());
  // Jen vlastní domény z CORS_ORIGINS; prázdný seznam = žádné cross-origin požadavky.
  app.enableCors({
    origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
    credentials: true,
  });

  const document = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Pekárna API')
      .setDescription('Rezervace pečiva a plán výroby')
      .setVersion('0.1.0')
      .build(),
  );
  // UI na /api/docs, JSON na /api/docs-json (zdroj pro generovaného klienta).
  SwaggerModule.setup(`${API_PREFIX}/docs`, app, document, {
    jsonDocumentUrl: `${API_PREFIX}/docs-json`,
  });
}
