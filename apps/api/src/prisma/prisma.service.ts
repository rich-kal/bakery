import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { loadConfig } from '../config.js';

/**
 * Prisma klient pro celé API. Připojuje se líně při prvním dotazu, takže API nastartuje
 * i při výpadku DB (a `/api/ready` to nahlásí). Při ukončení procesu spojení zavře
 * (graceful shutdown přes `app.enableShutdownHooks()`).
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor() {
    super({
      adapter: new PrismaPg({
        connectionString: loadConfig().databaseUrl,
        // Nedostupná DB se má projevit rychle (readiness), ne až po výchozím timeoutu.
        connectionTimeoutMillis: 3000,
      }),
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
