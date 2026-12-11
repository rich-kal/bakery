import { ApiProperty } from '@nestjs/swagger';

const timeProperty = { pattern: '^\\d{2}:\\d{2}$' } as const;

export class PickupSlotDto {
  @ApiProperty({
    description: 'Stabilní identifikátor okna; formulář ho posílá jako `pickupSlot` v `createPublicOrder`.',
    example: '06:30-09:00',
  })
  id!: string;

  @ApiProperty({ ...timeProperty, description: 'Začátek (Europe/Prague).', example: '06:30' })
  from!: string;

  @ApiProperty({ ...timeProperty, description: 'Konec (Europe/Prague).', example: '09:00' })
  to!: string;

  @ApiProperty({ description: 'Popisek pro zákazníka.', example: '6:30–9:00' })
  label!: string;
}

/** Veřejné informace o pekárně pro zákaznický formulář. Nic z interního nastavení navíc. */
export class BakeryInfoDto {
  @ApiProperty({ example: 'Pekárna U Lípy' })
  name!: string;

  @ApiProperty({ example: '+420 777 123 456' })
  phone!: string;

  @ApiProperty({ example: 'Hlavní 12, Praha' })
  address!: string;

  @ApiProperty({ type: [PickupSlotDto], description: 'Výdejní okna seřazená podle začátku.' })
  pickupSlots!: PickupSlotDto[];

  @ApiProperty({
    ...timeProperty,
    description: 'Uzávěrka: na den D se objednává do D-1 v tento čas (Europe/Prague).',
    example: '14:00',
  })
  cutoffTime!: string;

  @ApiProperty({ description: 'Kolik dní dopředu lze objednat.', example: 7 })
  daysAhead!: number;

  @ApiProperty({ ...timeProperty, description: 'Zavírací doba (Europe/Prague).', example: '17:00' })
  closingTime!: string;
}
