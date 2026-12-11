import { Injectable } from '@nestjs/common';
import { type CalendarDate, fromDbDate, type SettingsRules, toDbDate } from '../domain/index.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** Co z nastavení pekárny potřebuje vytvoření objednávky na konkrétní den. */
export interface OrderingSettingsSnapshot {
  rules: SettingsRules;
  /** Výdejní okna `HH:MM-HH:MM`. */
  pickupSlots: readonly string[];
  /** Zavřené dny (stačí ty, které se týkají dne vyzvednutí). */
  closedDays: readonly CalendarDate[];
}

/**
 * Načte nastavení a zavřené dny pro den vyzvednutí. Samostatný provider, aby šel v testech
 * nahradit (Settings je jediný řádek sdílený celou DB) a aby ho ve Fázi 4 použila i
 * objednávka personálu.
 */
@Injectable()
export class OrderingSettings {
  constructor(private readonly prisma: PrismaService) {}

  /** `null`, když pekárna ještě nemá nastavení (chybí řádek `Settings`). */
  async forDay(date: CalendarDate): Promise<OrderingSettingsSnapshot | null> {
    const [settings, closed] = await Promise.all([
      this.prisma.settings.findUnique({ where: { id: 1 } }),
      this.prisma.closedDay.findMany({ where: { date: toDbDate(date) }, select: { date: true } }),
    ]);
    if (!settings) return null;
    return {
      rules: { cutoffTime: settings.cutoffTime, daysAhead: settings.daysAhead, openDays: settings.openDays ?? [] },
      pickupSlots: settings.pickupSlots,
      closedDays: closed.map((day) => fromDbDate(day.date)),
    };
  }
}
