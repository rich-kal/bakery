import { Controller, Get, Query, UseFilters } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators.js';
import { OrderErrorDto } from '../orders/dto/order-created.dto.js';
import { OrderErrorFilter } from '../orders/order-error.filter.js';
import { AvailabilityDto, AvailabilityQueryDto, CatalogDto, CatalogQueryDto } from './catalog.dto.js';
import { CatalogService } from './catalog.service.js';

/** Veřejná (nepřihlášená) část: co a kdy si zákazník může objednat. Chyby jako `OrderErrorDto`. */
@ApiTags('public')
@Public()
@Controller('public')
@UseFilters(OrderErrorFilter)
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('availability')
  @ApiOperation({
    operationId: 'getAvailability',
    summary: 'Dny, na které jde objednat (otevírací dny, zavřené dny, uzávěrka, max. daysAhead dopředu).',
  })
  @ApiOkResponse({ type: AvailabilityDto })
  @ApiBadRequestResponse({
    type: OrderErrorDto,
    description: 'Neplatné datum nebo rozsah (from > to, víc než daysAhead dní): VALIDATION_ERROR.',
  })
  @ApiServiceUnavailableResponse({
    type: OrderErrorDto,
    description: 'Pekárna nemá nastavení (BAKERY_NOT_CONFIGURED).',
  })
  availability(@Query() query: AvailabilityQueryDto): Promise<AvailabilityDto> {
    return this.catalog.availability(query.from, query.to);
  }

  @Get('catalog')
  @ApiOperation({
    operationId: 'getCatalog',
    summary: 'Výrobky, které se v daný den pečou, s cenou a zbývajícími kusy.',
  })
  @ApiOkResponse({ type: CatalogDto })
  @ApiBadRequestResponse({
    type: OrderErrorDto,
    description: 'Chybí nebo je neplatné datum (YYYY-MM-DD): VALIDATION_ERROR.',
  })
  @ApiConflictResponse({
    type: OrderErrorDto,
    description: 'Na tento den nejde objednat: DAY_NOT_ORDERABLE, důvod v details.reason (DayUnavailableReason).',
  })
  @ApiServiceUnavailableResponse({
    type: OrderErrorDto,
    description: 'Pekárna nemá nastavení (BAKERY_NOT_CONFIGURED).',
  })
  catalogForDay(@Query() query: CatalogQueryDto): Promise<CatalogDto> {
    return this.catalog.catalog(query.date);
  }
}
