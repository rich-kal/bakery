import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { Public } from '../auth/decorators.js';
import {
  AvailabilityDto,
  AvailabilityQueryDto,
  CatalogDto,
  CatalogQueryDto,
  DayUnavailableErrorDto,
} from './catalog.dto.js';
import { CatalogService } from './catalog.service.js';

/** Veřejná (nepřihlášená) část: co a kdy si zákazník může objednat. */
@ApiTags('public')
@Public()
@Controller('public')
export class CatalogController {
  constructor(private readonly catalog: CatalogService) {}

  @Get('availability')
  @ApiOperation({
    operationId: 'getAvailability',
    summary: 'Dny, na které jde objednat (otevírací dny, zavřené dny, uzávěrka, max. daysAhead dopředu).',
  })
  @ApiOkResponse({ type: AvailabilityDto })
  @ApiBadRequestResponse({ description: 'Neplatné datum nebo rozsah (from > to, víc než daysAhead dní).' })
  @ApiServiceUnavailableResponse({ description: 'Pekárna nemá vyplněné nastavení.' })
  availability(@Query() query: AvailabilityQueryDto): Promise<AvailabilityDto> {
    return this.catalog.availability(query.from, query.to);
  }

  @Get('catalog')
  @ApiOperation({
    operationId: 'getCatalog',
    summary: 'Výrobky, které se v daný den pečou, s cenou a zbývajícími kusy.',
  })
  @ApiOkResponse({ type: CatalogDto })
  @ApiBadRequestResponse({ description: 'Chybí nebo je neplatné datum (YYYY-MM-DD).' })
  @ApiConflictResponse({ type: DayUnavailableErrorDto, description: 'Na tento den nejde objednat.' })
  @ApiServiceUnavailableResponse({ description: 'Pekárna nemá vyplněné nastavení.' })
  catalogForDay(@Query() query: CatalogQueryDto): Promise<CatalogDto> {
    return this.catalog.catalog(query.date);
  }
}
