import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiProperty, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Public } from '../auth/decorators.js';
import { PrismaService } from '../prisma/prisma.service.js';

// Pojmenované schéma a operace: generovaný klient pak má typ `HealthDto` a metody `getHealth`/`getReady`.
export class HealthDto {
  @ApiProperty({ enum: ['ok'], enumName: 'HealthStatus', example: 'ok' })
  status!: 'ok';
}

@ApiTags('health')
@Public()
@Controller()
export class HealthController {
  constructor(
    private readonly prisma: PrismaService,
    @InjectPinoLogger(HealthController.name) private readonly logger: PinoLogger,
  ) {}

  /** Liveness: proces běží. Záměrně bez dotazu do DB. */
  @Get('health')
  @ApiOperation({ operationId: 'getHealth', summary: 'Liveness: proces API běží (bez dotazu do DB).' })
  @ApiOkResponse({ type: HealthDto })
  health(): HealthDto {
    return { status: 'ok' };
  }

  /** Readiness: API je připravené obsluhovat, tj. odpovídá i databáze. */
  @Get('ready')
  @ApiOperation({ operationId: 'getReady', summary: 'Readiness: API i databáze odpovídají.' })
  @ApiOkResponse({ type: HealthDto })
  @ApiServiceUnavailableResponse({ description: 'Databáze neodpovídá.' })
  async ready(): Promise<HealthDto> {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
    } catch (err) {
      this.logger.warn({ err }, 'Databáze neodpovídá');
      throw new ServiceUnavailableException('Databáze neodpovídá');
    }
    return { status: 'ok' };
  }
}
