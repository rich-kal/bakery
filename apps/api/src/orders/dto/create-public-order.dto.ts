import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  Equals,
  IsArray,
  IsEmail,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { MAX_ITEMS, MAX_QUANTITY } from '../order-input.js';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** Prázdný řetězec z formuláře = nevyplněno. */
const blankToUndefined = ({ value }: { value: unknown }) => {
  const trimmed = typeof value === 'string' ? value.trim() : value;
  return trimmed === '' ? undefined : trimmed;
};

export class OrderItemInputDto {
  @ApiProperty({ example: 'clx1rohlik0000' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  productId!: string;

  @ApiProperty({ minimum: 1, maximum: MAX_QUANTITY, example: 6 })
  @IsInt()
  @Min(1)
  @Max(MAX_QUANTITY)
  quantity!: number;
}

export class CreatePublicOrderDto {
  @ApiProperty({ description: 'Den vyzvednutí (Europe/Prague).', example: '2026-12-12', format: 'date' })
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'pickupDate musí být ve tvaru YYYY-MM-DD' })
  pickupDate!: string;

  @ApiProperty({ description: 'Výdejní okno z nastavení pekárny.', example: '06:30-09:00' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(20)
  pickupSlot!: string;

  @ApiProperty({ type: [OrderItemInputDto], minItems: 1, maxItems: MAX_ITEMS })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => OrderItemInputDto)
  items!: OrderItemInputDto[];

  @ApiProperty({ example: 'Jana Nováková', maxLength: 100 })
  @Transform(trim)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  customerName!: string;

  @ApiProperty({ description: 'České telefonní číslo, uloží se jako +420XXXXXXXXX.', example: '777 123 456' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(30)
  phone!: string;

  @ApiPropertyOptional({ example: 'jana@example.cz', maxLength: 254 })
  @Transform(blankToUndefined)
  @IsOptional()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiPropertyOptional({ example: 'Rohlíky prosím dobře propečené.', maxLength: 500 })
  @Transform(blankToUndefined)
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;

  @ApiProperty({ description: 'Souhlas se zpracováním osobních údajů, musí být true.', enum: [true] })
  @Equals(true, { message: 'Bez souhlasu se zpracováním údajů nelze objednat.' })
  consent!: boolean;

  /**
   * Honeypot proti botům: ve formuláři skryté pole, člověk ho nevyplní. Vyplněné = bot,
   * objednávka se tváří jako přijatá, ale neuloží se.
   */
  @ApiPropertyOptional({ description: 'Nevyplňovat (ochrana proti botům).', maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  website?: string;
}
