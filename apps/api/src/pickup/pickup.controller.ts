import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query, UseFilters } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ApiAuth } from '../auth/api-auth.decorator.js';
import type { AuthUser } from '../auth/auth-user.js';
import { CurrentUser, Roles } from '../auth/decorators.js';
import { PickupErrorFilter } from './pickup-error.filter.js';
import { PickupErrorDto, PickupListDto, PickupOrderDto, PickupQueryDto } from './pickup.dto.js';
import { PickupService } from './pickup.service.js';

const CROSS_SITE =
  'Zápis musí přijít z webu pekárny (Sec-Fetch-Site / Origin), jinak 403 CROSS_SITE_REQUEST (ochrana proti CSRF).';

/**
 * Výdej u pultu (personál). Do logu jde jen ID objednávky a uživatele, nikdy jméno, telefon
 * ani hledaný text (dotaz `q` bývá jméno nebo číslo zákazníka).
 */
@ApiTags('pickup')
@ApiAuth()
@Roles('OWNER', 'STAFF')
@Controller('pickup')
@UseFilters(PickupErrorFilter)
export class PickupController {
  constructor(
    private readonly pickup: PickupService,
    @InjectPinoLogger(PickupController.name) private readonly logger: PinoLogger,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'getPickupList',
    summary: 'Objednávky k výdeji na den (výchozí dnes v Praze), podle okna a jména, s hledáním.',
  })
  @ApiOkResponse({ type: PickupListDto })
  @ApiBadRequestResponse({ type: PickupErrorDto, description: 'Neplatné datum nebo dotaz (VALIDATION_ERROR).' })
  list(@Query() query: PickupQueryDto): Promise<PickupListDto> {
    return this.pickup.list(query.date, query.q);
  }

  @Post(':id/picked-up')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'markPickedUp',
    summary: 'Vyzvednuto: NEW → PICKED_UP (čas z hodin serveru). Už vyzvednutou vrátí beze změny.',
    description: CROSS_SITE,
  })
  @ApiOkResponse({ type: PickupOrderDto })
  @ApiNotFoundResponse({ type: PickupErrorDto, description: 'Objednávka neexistuje (ORDER_NOT_FOUND).' })
  @ApiConflictResponse({
    type: PickupErrorDto,
    description: 'Zrušenou nebo nevyzvednutou (NO_SHOW) objednávku nejde vyzvednout (INVALID_TRANSITION).',
  })
  async markPickedUp(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<PickupOrderDto> {
    const order = await this.pickup.markPickedUp(id);
    this.logger.info({ event: 'pickup.picked_up', orderId: id, userId: user.id }, 'Objednávka vyzvednuta');
    return order;
  }

  @Post(':id/undo')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    operationId: 'undoPickedUp',
    summary: 'Oprava omylu u pultu: PICKED_UP → NEW, jen v den vyzvednutí. Objednávku v NEW vrátí beze změny.',
    description: CROSS_SITE,
  })
  @ApiOkResponse({ type: PickupOrderDto })
  @ApiNotFoundResponse({ type: PickupErrorDto, description: 'Objednávka neexistuje (ORDER_NOT_FOUND).' })
  @ApiConflictResponse({
    type: PickupErrorDto,
    description:
      'Vrátit nejde (INVALID_TRANSITION): details.reason NOT_PICKED_UP (zrušená, NO_SHOW) nebo NOT_SAME_DAY.',
  })
  async undoPickedUp(@Param('id') id: string, @CurrentUser() user: AuthUser): Promise<PickupOrderDto> {
    const order = await this.pickup.undoPickedUp(id);
    this.logger.info({ event: 'pickup.undone', orderId: id, userId: user.id }, 'Vyzvednutí vráceno');
    return order;
  }
}
