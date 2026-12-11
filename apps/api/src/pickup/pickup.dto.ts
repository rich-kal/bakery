import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { IsCalendarDate } from '../common/calendar-date.js';
import { OrderSource, OrderStatus } from '../generated/prisma/enums.js';
import { PICKUP_ERROR_CODES, type PickupErrorCode } from './pickup-error.js';

const dateProperty = { type: String, format: 'date', example: '2026-12-12' } as const;

export class PickupQueryDto {
  @ApiPropertyOptional({ ...dateProperty, description: 'Den výdeje. Výchozí: dnes (Europe/Prague).' })
  @IsOptional()
  @IsCalendarDate()
  date?: string;

  @ApiPropertyOptional({
    description:
      'Hledání: kód (bez ohledu na velikost písmen, i začátek), část jména (bez diakritiky), ' +
      'část telefonu (aspoň 3 číslice, s mezerami i s +420).',
    example: 'novak',
    maxLength: 100,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  q?: string;
}

export class PickupItemDto {
  @ApiProperty({ example: 'Rohlík' })
  name!: string;

  @ApiProperty({ example: 'ks' })
  unit!: string;

  @ApiProperty({ example: 6 })
  quantity!: number;
}

export class PickupOrderDto {
  @ApiProperty({ description: 'ID objednávky (pro vyzvednutí a vrácení).' })
  id!: string;

  @ApiProperty({ description: 'Kód rezervace.', example: 'K7P2' })
  code!: string;

  @ApiProperty({ example: 'Jana Nováková' })
  customerName!: string;

  @ApiProperty({ description: 'Telefon pro zobrazení.', example: '+420 777 123 456' })
  phone!: string;

  @ApiProperty(dateProperty)
  pickupDate!: string;

  @ApiProperty({ description: 'Výdejní okno.', example: '06:30-09:00' })
  pickupSlot!: string;

  @ApiProperty({ type: [PickupItemDto], description: 'Položky podle pořadí výrobků v sortimentu.' })
  items!: PickupItemDto[];

  @ApiProperty({ description: 'Cena celkem v haléřích (ceny v okamžiku objednávky).', example: 2100 })
  totalHalere!: number;

  @ApiProperty({ enum: OrderStatus, enumName: 'OrderStatus' })
  status!: OrderStatus;

  @ApiProperty({ enum: OrderSource, enumName: 'OrderSource' })
  source!: OrderSource;

  @ApiProperty({ type: String, format: 'date-time', nullable: true, description: 'Kdy se objednávka vyzvedla.' })
  pickedUpAt!: string | null;
}

export class PickupListDto {
  @ApiProperty(dateProperty)
  date!: string;

  @ApiProperty({
    type: [PickupOrderDto],
    description:
      'Objednávky dne ve stavech NEW, PICKED_UP a NO_SHOW (zrušené se nevydávají), ' +
      'seřazené podle výdejního okna a jména.',
  })
  orders!: PickupOrderDto[];
}

export class PickupErrorDto {
  @ApiProperty({ example: 409 })
  statusCode!: number;

  @ApiProperty({
    enum: PICKUP_ERROR_CODES,
    enumName: 'PickupErrorCode',
    example: 'INVALID_TRANSITION',
    description:
      '400: VALIDATION_ERROR (details.messages). 404: ORDER_NOT_FOUND. 409: INVALID_TRANSITION ' +
      '(details.from, details.to, u vrácení details.reason NOT_PICKED_UP | NOT_SAME_DAY). ' +
      '503: TEMPORARILY_UNAVAILABLE. 500: INTERNAL_ERROR.',
  })
  code!: PickupErrorCode;

  @ApiProperty({ example: 'Objednávku nelze převést ze stavu CANCELLED do PICKED_UP.' })
  message!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true })
  details?: Record<string, unknown>;
}
