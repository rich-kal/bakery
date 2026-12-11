import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderSource, OrderStatus } from '../../generated/prisma/enums.js';

export class OrderItemSummaryDto {
  @ApiProperty()
  productId!: string;

  @ApiProperty({ example: 'Rohlík' })
  name!: string;

  @ApiProperty({ example: 'ks' })
  unit!: string;

  @ApiProperty({ example: 6 })
  quantity!: number;

  @ApiProperty({ description: 'Cena za jednotku v haléřích v okamžiku objednávky.', example: 350 })
  unitPriceHalere!: number;

  @ApiProperty({ description: 'Cena položky v haléřích.', example: 2100 })
  totalHalere!: number;
}

export class OrderCreatedDto {
  @ApiProperty({ description: 'Kód rezervace pro výdej.', example: 'K7P2' })
  code!: string;

  @ApiProperty({
    description: 'Tajný token pro odkaz na zrušení. Vrací se jen jednou, při vytvoření.',
    example: 'q0vW3f9Yx8m2A1bC4dE5fG6hI7jK8lM9nO0pQ1rS2tU',
  })
  cancelToken!: string;

  @ApiProperty({ format: 'date', example: '2026-12-12' })
  pickupDate!: string;

  @ApiProperty({ example: '06:30-09:00' })
  pickupSlot!: string;

  @ApiProperty({ example: 'Jana Nováková' })
  customerName!: string;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status!: OrderStatus;

  @ApiProperty({ enum: OrderSource, enumName: 'OrderSource' })
  source!: OrderSource;

  @ApiProperty({ type: [OrderItemSummaryDto] })
  items!: OrderItemSummaryDto[];

  @ApiProperty({ description: 'Celková cena v haléřích.', example: 2100 })
  totalHalere!: number;
}

/** Tělo chybové odpovědi objednávky (400/409/503 s kódem z `OrderErrorCode`). */
export class OrderErrorDto {
  @ApiProperty({ example: 409 })
  statusCode!: number;

  @ApiProperty({
    example: 'CAPACITY_EXCEEDED',
    description:
      'INVALID_PHONE | INVALID_DATE | DUPLICATE_PRODUCT | INVALID_QUANTITY | NO_ITEMS | UNKNOWN_SLOT | ' +
      'DAY_NOT_ORDERABLE | PRODUCT_NOT_AVAILABLE | CAPACITY_EXCEEDED | BAKERY_NOT_CONFIGURED',
  })
  code!: string;

  @ApiProperty({ example: 'Rohlík: zbývá jen 3 ks.' })
  message!: string;

  @ApiPropertyOptional({
    type: 'object',
    additionalProperties: true,
    description: 'Upřesnění, např. { productId, productName, remaining, requested } nebo { reason }.',
  })
  details?: Record<string, unknown>;
}
