import { Controller, Get, Res, UseFilters } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiServiceUnavailableResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { Public } from '../auth/decorators.js';
import { OrderErrorDto } from '../orders/dto/order-created.dto.js';
import { OrderErrorFilter } from '../orders/order-error.filter.js';
import { BakeryInfoDto } from './bakery.dto.js';
import { BakeryService } from './bakery.service.js';

/** Data se mění jen v nastavení (Fáze 6); minuta zpoždění po změně nevadí. */
export const BAKERY_INFO_CACHE_CONTROL = 'public, max-age=60';

@ApiTags('public')
@Public()
@Controller('public/bakery')
@UseFilters(OrderErrorFilter)
export class BakeryController {
  constructor(private readonly bakery: BakeryService) {}

  @Get()
  @ApiOperation({
    operationId: 'getBakeryInfo',
    summary: 'Kontakt na pekárnu, výdejní okna a pravidla objednávání (uzávěrka, dny dopředu).',
  })
  @ApiOkResponse({ type: BakeryInfoDto })
  @ApiServiceUnavailableResponse({
    type: OrderErrorDto,
    description: 'Pekárna nemá nastavení (BAKERY_NOT_CONFIGURED).',
  })
  async info(@Res({ passthrough: true }) res: Response): Promise<BakeryInfoDto> {
    const info = await this.bakery.info();
    // Až po úspěchu (`@Header` by ji poslal i u 503 a chyba by zůstala minutu v cache).
    res.setHeader('Cache-Control', BAKERY_INFO_CACHE_CONTROL);
    return info;
  }
}
