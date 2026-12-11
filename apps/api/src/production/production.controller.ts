import { Controller, Get, Query, UseFilters } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ApiAuth } from '../auth/api-auth.decorator.js';
import { Roles } from '../auth/decorators.js';
import { OrderErrorDto } from '../orders/dto/order-created.dto.js';
import { OrderErrorFilter } from '../orders/order-error.filter.js';
import { ProductionHistoryDto, ProductionPlanDto, ProductionQueryDto } from './production.dto.js';
import { ProductionService } from './production.service.js';

/** Plán výroby pro pekaře a historie stejných dnů v týdnu. Jen přihlášený personál. */
@ApiTags('production')
@ApiAuth()
@Roles('OWNER', 'STAFF')
@Controller('production')
@UseFilters(OrderErrorFilter)
export class ProductionController {
  constructor(private readonly production: ProductionService) {}

  @Get()
  @ApiOperation({
    operationId: 'getProductionPlan',
    summary: 'Plán výroby na den: objednáno + rezerva = napéct pro každý výrobek; uzamčení uzávěrkou.',
  })
  @ApiOkResponse({ type: ProductionPlanDto })
  @ApiBadRequestResponse({ type: OrderErrorDto, description: 'Neplatné datum (YYYY-MM-DD): VALIDATION_ERROR.' })
  @ApiServiceUnavailableResponse({
    type: OrderErrorDto,
    description: 'Pekárna nemá nastavení (BAKERY_NOT_CONFIGURED).',
  })
  plan(@Query() query: ProductionQueryDto): Promise<ProductionPlanDto> {
    return this.production.plan(query.date);
  }

  @Get('history')
  @ApiOperation({
    operationId: 'getProductionHistory',
    summary:
      'Historie k plánu: posledních 4 stejných dnů v týdnu (bez zavřených), objednáno / vyzvednuto / nevyzvednuto.',
  })
  @ApiOkResponse({ type: ProductionHistoryDto })
  @ApiBadRequestResponse({ type: OrderErrorDto, description: 'Neplatné datum (YYYY-MM-DD): VALIDATION_ERROR.' })
  history(@Query() query: ProductionQueryDto): Promise<ProductionHistoryDto> {
    return this.production.history(query.date);
  }
}
