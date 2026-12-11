import { Injectable } from '@nestjs/common';
import { Clock } from '../common/clock.js';
import {
  addDays,
  bufferFor,
  type CalendarDate,
  cutoffInstant,
  fromDbDate,
  historyDates,
  historyLookbackRange,
  isOpenDay,
  isPlanLocked,
  isProductAvailable,
  parseCalendarDate,
  pragueDate,
  toBake,
  toDbDate,
} from '../domain/index.js';
import { BAKERY_NOT_CONFIGURED_MESSAGE, OrderError } from '../orders/order-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ProductionHistoryDto, ProductionPlanDto } from './production.dto.js';
import { historyPieces, plannedPieces } from './production.queries.js';

const PRODUCT_SELECT = {
  id: true,
  name: true,
  unit: true,
  active: true,
  bakeDays: true,
  bufferPcs: true,
  bufferPct: true,
} as const;

@Injectable()
export class ProductionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: Clock,
  ) {}

  /**
   * Plán výroby na den `date` (výchozí zítra v Praze): pro každý výrobek objednáno, rezerva
   * a napéct (pravidlo 5, jen přes doménové `bufferFor`/`toBake`). Od uzávěrky D-1 je plán
   * uzamčený (pravidlo 1) a objednávky personálu vytvořené po ní jsou v `orderedAfterCutoff`.
   */
  async plan(dateParam?: string): Promise<ProductionPlanDto> {
    const now = this.clock.now();
    const date = this.resolveDate(dateParam, now);
    const settings = await this.loadSettings();
    const cutoffAt = cutoffInstant(date, settings.cutoffTime);

    const [closed, products, pieces] = await Promise.all([
      this.prisma.closedDay.findMany({ where: { date: toDbDate(date) }, select: { date: true } }),
      this.loadProducts(),
      plannedPieces(this.prisma, date, cutoffAt),
    ]);

    const items = products
      .map((product) => ({ product, onBakeDay: isProductAvailable(product, date), pieces: pieces.get(product.id) }))
      .filter(({ onBakeDay, pieces: p }) => onBakeDay || (p?.ordered ?? 0) > 0)
      .map(({ product, onBakeDay, pieces: p }) => {
        const ordered = p?.ordered ?? 0;
        return {
          productId: product.id,
          name: product.name,
          unit: product.unit,
          onBakeDay,
          ordered,
          orderedAfterCutoff: p?.afterCutoff ?? 0,
          bufferPcs: product.bufferPcs,
          bufferPct: product.bufferPct,
          buffer: bufferFor(ordered, product.bufferPcs, product.bufferPct),
          toBake: toBake(ordered, product.bufferPcs, product.bufferPct),
        };
      });

    return {
      date,
      open: isOpenDay(
        date,
        settings.openDays,
        closed.map((row) => fromDbDate(row.date)),
      ),
      locked: isPlanLocked(date, now, settings.cutoffTime),
      cutoffAt: cutoffAt.toISOString(),
      products: items,
    };
  }

  /**
   * Historie k plánu na den `date`: poslední 4 stejné dny v týdnu před `date` bez zavřených dnů,
   * pro každý výrobek objednáno / vyzvednuto / nevyzvednuto. Jeden agregační dotaz na všechny dny.
   */
  async history(dateParam?: string): Promise<ProductionHistoryDto> {
    const date = this.resolveDate(dateParam, this.clock.now());
    const range = historyLookbackRange(date);
    const closed = await this.prisma.closedDay.findMany({
      where: { date: { gte: toDbDate(range.from), lte: toDbDate(range.to) } },
      select: { date: true },
    });
    const dates = historyDates(
      date,
      closed.map((row) => fromDbDate(row.date)),
    );

    const [products, rows] = await Promise.all([this.loadProducts(), historyPieces(this.prisma, dates)]);
    const byKey = new Map(rows.map((row) => [`${row.productId}|${row.date}`, row]));
    const withHistory = new Set(rows.map((row) => row.productId));

    return {
      date,
      dates,
      products: products
        .filter((product) => isProductAvailable(product, date) || withHistory.has(product.id))
        .map((product) => ({
          productId: product.id,
          name: product.name,
          unit: product.unit,
          days: dates.map((day) => {
            const row = byKey.get(`${product.id}|${day}`);
            return { date: day, ordered: row?.ordered ?? 0, pickedUp: row?.pickedUp ?? 0, noShow: row?.noShow ?? 0 };
          }),
        })),
    };
  }

  private resolveDate(dateParam: string | undefined, now: Date): CalendarDate {
    return dateParam ? parseCalendarDate(dateParam) : addDays(pragueDate(now), 1);
  }

  /** Všechny výrobky (i neaktivní: mohou mít objednávky), podle sortOrder a názvu. Sortiment je malý. */
  private loadProducts() {
    return this.prisma.product.findMany({
      select: PRODUCT_SELECT,
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  private async loadSettings(): Promise<{ cutoffTime: string; openDays: number[] }> {
    const settings = await this.prisma.settings.findUnique({
      where: { id: 1 },
      select: { cutoffTime: true, openDays: true },
    });
    if (!settings) throw new OrderError('BAKERY_NOT_CONFIGURED', BAKERY_NOT_CONFIGURED_MESSAGE);
    return { cutoffTime: settings.cutoffTime, openDays: settings.openDays ?? [] };
  }
}
