import { BadRequestException, ConflictException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import {
  checkDayOrderable,
  type DayUnavailableReason,
  isProductAvailable,
  type SettingsRules,
} from '../domain/availability.js';
import { remaining } from '../domain/capacity.js';
import {
  addDays,
  type CalendarDate,
  diffDays,
  fromDbDate,
  parseCalendarDate,
  pragueDate,
  toDbDate,
} from '../domain/time.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AvailabilityDto, CatalogDto, DayUnavailableErrorDto } from './catalog.dto.js';
import { orderedPieces } from '../common/ordered-pieces.js';

/** Hláška pro zákazníka ke každému důvodu nedostupnosti. */
export const DAY_UNAVAILABLE_MESSAGES: Readonly<Record<DayUnavailableReason, string>> = {
  TOO_EARLY: 'Objednávat lze nejdříve na zítřek.',
  TOO_FAR_AHEAD: 'Na tak vzdálený den ještě objednávat nelze.',
  NOT_OPEN_WEEKDAY: 'V tento den v týdnu má pekárna zavřeno.',
  CLOSED_DAY: 'V tento den má pekárna zavřeno.',
  AFTER_CUTOFF: 'Na tento den už nelze objednat, uzávěrka proběhla.',
};

@Injectable()
export class CatalogService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /** Dny `from`–`to` (včetně) s příznakem, zda je jde objednat (pravidla 1 a 3, zákazník). */
  async availability(fromParam?: string, toParam?: string): Promise<AvailabilityDto> {
    const now = this.clock.now();
    const settings = await this.loadSettings();
    const today = pragueDate(now);
    const from = fromParam ? parseCalendarDate(fromParam) : addDays(today, 1);
    const to = toParam ? parseCalendarDate(toParam) : addDays(today, settings.daysAhead);

    const span = diffDays(to, from);
    if (span < 0) throw new BadRequestException('Datum „from“ musí být nejpozději „to“.');
    if (span > settings.daysAhead) {
      throw new BadRequestException(`Rozsah může mít nejvýš ${settings.daysAhead} dní po „from“.`);
    }

    const closedDays = await this.closedDaysBetween(from, to);
    const days = [];
    for (let offset = 0; offset <= span; offset += 1) {
      const date = addDays(from, offset);
      const result = checkDayOrderable(date, settings, closedDays, now);
      days.push({ date, orderable: result.orderable, reason: result.orderable ? null : result.reason });
    }
    return { from, to, days };
  }

  /**
   * Výrobky, které se pečou v den `date` (aktivní, podle `bakeDays`, seřazené podle `sortOrder`),
   * se zbývajícími kusy. Den, na který zákazník nemůže objednat, skončí 409 s důvodem.
   */
  async catalog(dateParam: string): Promise<CatalogDto> {
    const now = this.clock.now();
    const date = parseCalendarDate(dateParam);
    const settings = await this.loadSettings();
    const closedDays = await this.closedDaysBetween(date, date);

    const day = checkDayOrderable(date, settings, closedDays, now);
    if (!day.orderable) {
      const body: DayUnavailableErrorDto = {
        statusCode: 409,
        error: 'Conflict',
        message: DAY_UNAVAILABLE_MESSAGES[day.reason],
        reason: day.reason,
      };
      throw new ConflictException(body);
    }

    const products = (
      await this.prisma.product.findMany({
        where: { active: true },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      })
    ).filter((product) => isProductAvailable(product, date));

    // Zbývající kusy jen u výrobků s limitem, jedním agregačním dotazem.
    const limited = products.filter((p) => p.dailyLimit !== null).map((p) => p.id);
    const ordered = await orderedPieces(this.prisma, date, limited);

    return {
      date,
      products: products.map((p) => ({
        id: p.id,
        name: p.name,
        description: p.description,
        priceHalere: p.priceHalere,
        unit: p.unit,
        remaining: remaining(p.dailyLimit, ordered.get(p.id) ?? 0),
      })),
    };
  }

  private async loadSettings(): Promise<SettingsRules> {
    const settings = await this.prisma.settings.findUnique({
      where: { id: 1 },
      select: { cutoffTime: true, daysAhead: true, openDays: true },
    });
    if (!settings) throw new ServiceUnavailableException('Pekárna zatím nemá vyplněné nastavení.');
    return settings;
  }

  private async closedDaysBetween(from: CalendarDate, to: CalendarDate): Promise<CalendarDate[]> {
    const rows = await this.prisma.closedDay.findMany({
      where: { date: { gte: toDbDate(from), lte: toDbDate(to) } },
      select: { date: true },
    });
    return rows.map((row) => fromDbDate(row.date));
  }
}
