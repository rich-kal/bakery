import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional } from 'class-validator';
import { IsCalendarDate } from '../common/calendar-date.js';

const dateProperty = { type: String, format: 'date', example: '2026-12-12' } as const;

export class ProductionQueryDto {
  @ApiPropertyOptional({ ...dateProperty, description: 'Den výroby / vyzvednutí. Výchozí: zítra (Europe/Prague).' })
  @IsOptional()
  @IsCalendarDate()
  date?: string;
}

export class ProductionItemDto {
  @ApiProperty()
  productId!: string;

  @ApiProperty({ example: 'Rohlík' })
  name!: string;

  @ApiProperty({ example: 'ks' })
  unit!: string;

  @ApiProperty({
    description:
      'Peče se výrobek ten den podle sortimentu (aktivní, den v bakeDays)? false = výrobek se v plánu objevil ' +
      'jen proto, že na něj existují objednávky (např. po změně sortimentu nebo z pultu).',
  })
  onBakeDay!: boolean;

  @ApiProperty({ description: 'Objednáno: kusy v objednávkách NEW + PICKED_UP.', example: 40 })
  ordered!: number;

  @ApiProperty({
    description:
      'Z `ordered` kusy v objednávkách vytvořených po uzávěrce (personál po telefonu nebo u pultu), ' +
      'pro zvýraznění v uzamčeném plánu.',
    example: 2,
  })
  orderedAfterCutoff!: number;

  @ApiProperty({ description: 'Rezerva na pult nastavená u výrobku, v kusech.', example: 5 })
  bufferPcs!: number;

  @ApiProperty({
    description: 'Rezerva na pult nastavená u výrobku jako podíl objednaného (0.1 = 10 %).',
    example: 0.1,
  })
  bufferPct!: number;

  @ApiProperty({
    description:
      'Rezerva: max(bufferPcs, ceil(ordered * bufferPct)). V zavřený den (`open: false`) a u výrobku, ' +
      'který se ten den nepeče (`onBakeDay: false`), je 0: na pultu se neprodává.',
    example: 5,
  })
  buffer!: number;

  @ApiProperty({ description: 'Napéct: ordered + buffer.', example: 45 })
  toBake!: number;
}

export class ProductionPlanDto {
  @ApiProperty(dateProperty)
  date!: string;

  @ApiProperty({
    description: 'Má pekárna ten den otevřeno (otevírací den v týdnu a není zavřený den)?',
  })
  open!: boolean;

  @ApiProperty({
    description:
      'Plán je uzamčený: uplynula uzávěrka (D-1 cutoffTime, Europe/Prague), zákazníci už objednávat nemohou. ' +
      'Další objednávky personálu se přičtou a jsou v `orderedAfterCutoff`.',
  })
  locked!: boolean;

  @ApiProperty({
    type: String,
    format: 'date-time',
    description: 'Okamžik uzávěrky pro tento den (UTC).',
    example: '2026-12-11T13:00:00.000Z',
  })
  cutoffAt!: string;

  @ApiProperty({
    type: [ProductionItemDto],
    description: 'Výrobky, které se ten den pečou, a výrobky s objednávkami na ten den; podle sortOrder a názvu.',
  })
  products!: ProductionItemDto[];
}

export class ProductionHistoryDayDto {
  @ApiProperty(dateProperty)
  date!: string;

  @ApiProperty({
    description:
      'Objednáno: kusy ve všech objednávkách kromě zrušených, tedy PICKED_UP + NO_SHOW a případně NEW, ' +
      'které job ještě nepřepnul na NO_SHOW. Proto ordered ≥ pickedUp + noShow.',
    example: 42,
  })
  ordered!: number;

  @ApiProperty({ description: 'Vyzvednuto (PICKED_UP).', example: 39 })
  pickedUp!: number;

  @ApiProperty({ description: 'Nevyzvednuto (NO_SHOW).', example: 3 })
  noShow!: number;
}

export class ProductionHistoryItemDto {
  @ApiProperty()
  productId!: string;

  @ApiProperty({ example: 'Rohlík' })
  name!: string;

  @ApiProperty({ example: 'ks' })
  unit!: string;

  @ApiProperty({
    type: [ProductionHistoryDayDto],
    description: 'Jeden záznam pro každý den z `dates`, ve stejném pořadí (den bez objednávek = nuly).',
  })
  days!: ProductionHistoryDayDto[];
}

export class ProductionHistoryDto {
  @ApiProperty({ ...dateProperty, description: 'Den plánu, ke kterému historie patří.' })
  date!: string;

  @ApiProperty({
    type: [String],
    format: 'date',
    description:
      'Až 4 předchozí stejné dny v týdnu, nejnovější první. Zavřené dny se přeskočí (vezme se další stejný ' +
      'den v týdnu dřív, nejvýš 12 týdnů zpět). Dny mimo otevírací dny v týdnu (`openDays`) se nepřeskakují: ' +
      'openDays je dnešní nastavení, ne historický fakt, historie ukazuje, co v ty dny skutečně bylo.',
    example: ['2026-12-05', '2026-11-28', '2026-11-21', '2026-11-14'],
  })
  dates!: string[];

  @ApiProperty({
    type: [ProductionHistoryItemDto],
    description: 'Výrobky, které se v den `date` pečou, a výrobky s objednávkami v `dates`; podle sortOrder a názvu.',
  })
  products!: ProductionHistoryItemDto[];
}
