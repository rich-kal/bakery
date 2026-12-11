import { Body, Controller, HttpCode, HttpStatus, Post, UseFilters, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiInternalServerErrorResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Public } from '../auth/decorators.js';
import { CreatePublicOrderDto } from './dto/create-public-order.dto.js';
import { OrderCreatedDto, OrderErrorDto } from './dto/order-created.dto.js';
import { HoneypotResponder } from './honeypot.js';
import { OrderCreationService } from './order-creation.service.js';
import { OrderErrorFilter } from './order-error.filter.js';

/** Limit vytvoření objednávky z jedné IP adresy (skutečné IP klienta, viz `trust proxy`). */
export const PUBLIC_ORDER_RATE_LIMIT = { limit: 5, ttl: 60_000 } as const;

@ApiTags('public')
@Public()
@Controller('public/orders')
@UseFilters(OrderErrorFilter)
export class PublicOrdersController {
  constructor(
    private readonly orders: OrderCreationService,
    private readonly honeypot: HoneypotResponder,
    @InjectPinoLogger(PublicOrdersController.name) private readonly logger: PinoLogger,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: PUBLIC_ORDER_RATE_LIMIT })
  @ApiOperation({
    operationId: 'createPublicOrder',
    summary: 'Zákazník vytvoří rezervaci (bez přihlášení). Vrací kód rezervace a token pro zrušení.',
  })
  @ApiCreatedResponse({ type: OrderCreatedDto })
  @ApiBadRequestResponse({ type: OrderErrorDto, description: 'Neplatný vstup (VALIDATION_ERROR a další kódy 400).' })
  @ApiConflictResponse({
    type: OrderErrorDto,
    description: 'Den nejde objednat, výrobek není dostupný nebo nezbývá dost kusů.',
  })
  @ApiTooManyRequestsResponse({
    type: OrderErrorDto,
    description: `Víc než ${PUBLIC_ORDER_RATE_LIMIT.limit} objednávek za minutu z jedné IP (TOO_MANY_REQUESTS).`,
  })
  @ApiServiceUnavailableResponse({
    type: OrderErrorDto,
    description: 'Pekárna nemá nastavení (BAKERY_NOT_CONFIGURED) nebo DB nestíhá (TEMPORARILY_UNAVAILABLE).',
  })
  @ApiInternalServerErrorResponse({ type: OrderErrorDto, description: 'Neočekávaná chyba (INTERNAL_ERROR).' })
  async create(@Body() dto: CreatePublicOrderDto): Promise<OrderCreatedDto> {
    const { website, consent: _consent, ...input } = dto;
    if (website) {
      // Bez osobních údajů: jen že honeypot zachytil požadavek.
      this.logger.warn({ event: 'honeypot', items: input.items.length }, 'Honeypot: objednávka zahozena');
      return this.honeypot.fakeOrder(input);
    }
    const order = await this.orders.create(input, { actor: 'customer', source: 'WEB' });
    this.logger.info({ event: 'order.created', code: order.code, items: order.items.length }, 'Objednávka vytvořena');
    return {
      code: order.code,
      cancelToken: order.cancelToken,
      pickupDate: order.pickupDate,
      pickupSlot: order.pickupSlot,
      customerName: order.customerName,
      status: order.status,
      source: order.source,
      items: order.items,
      totalHalere: order.totalHalere,
    };
  }
}
