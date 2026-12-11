import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { IsCalendarDate } from '../common/calendar-date.js';
import type { DayUnavailableReason } from '../domain/availability.js';

/** Důvody nedostupnosti dne, shodné s doménou (`checkDayOrderable`). */
export const DAY_UNAVAILABLE_REASONS = [
  'TOO_EARLY',
  'TOO_FAR_AHEAD',
  'NOT_OPEN_WEEKDAY',
  'CLOSED_DAY',
  'AFTER_CUTOFF',
] as const satisfies readonly DayUnavailableReason[];

const reasonProperty = {
  enum: DAY_UNAVAILABLE_REASONS,
  enumName: 'DayUnavailableReason',
  description:
    'Proč den nejde objednat: TOO_EARLY (dnes nebo minulost), TOO_FAR_AHEAD (dál než daysAhead), ' +
    'NOT_OPEN_WEEKDAY (v tento den v týdnu je zavřeno), CLOSED_DAY (svátek, dovolená), ' +
    'AFTER_CUTOFF (uplynula uzávěrka D-1).',
} as const;

const dateProperty = { type: String, format: 'date', example: '2026-12-12' } as const;

export class AvailabilityQueryDto {
  @ApiPropertyOptional({ ...dateProperty, description: 'První den (včetně). Výchozí: zítra (Europe/Prague).' })
  @IsOptional()
  @IsCalendarDate()
  from?: string;

  @ApiPropertyOptional({
    ...dateProperty,
    description: 'Poslední den (včetně). Výchozí: dnes + daysAhead. Rozsah nejvýš daysAhead dní po `from`.',
  })
  @IsOptional()
  @IsCalendarDate()
  to?: string;
}

export class DayAvailabilityDto {
  @ApiProperty(dateProperty)
  date!: string;

  @ApiProperty({ description: 'Jde na tento den objednat?' })
  orderable!: boolean;

  @ApiProperty({ ...reasonProperty, nullable: true, type: String })
  reason!: DayUnavailableReason | null;
}

export class AvailabilityDto {
  @ApiProperty(dateProperty)
  from!: string;

  @ApiProperty(dateProperty)
  to!: string;

  @ApiProperty({ type: [DayAvailabilityDto] })
  days!: DayAvailabilityDto[];
}

export class CatalogQueryDto {
  @ApiProperty({ ...dateProperty, description: 'Den vyzvednutí (Europe/Prague).' })
  @IsCalendarDate()
  date!: string;
}

export class CatalogProductDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Chléb kmínový 1 kg' })
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ description: 'Cena za jednotku v haléřích.', example: 4900 })
  priceHalere!: number;

  @ApiProperty({ example: 'ks' })
  unit!: string;

  @ApiProperty({
    type: Number,
    nullable: true,
    description: 'Kolik kusů na den ještě zbývá; null = výrobek nemá denní limit.',
    example: 12,
  })
  remaining!: number | null;
}

export class CatalogDto {
  @ApiProperty(dateProperty)
  date!: string;

  @ApiProperty({ type: [CatalogProductDto], description: 'Výrobky, které se ten den pečou, podle sortOrder.' })
  products!: CatalogProductDto[];
}

/** Tělo odpovědi 409, když na den nejde objednat. */
export class DayUnavailableErrorDto {
  @ApiProperty({ example: 409 })
  statusCode!: number;

  @ApiProperty({ example: 'Conflict' })
  error!: string;

  @ApiProperty({ example: 'Na tento den už nelze objednat, uzávěrka proběhla.' })
  message!: string;

  @ApiProperty(reasonProperty)
  reason!: DayUnavailableReason;
}
