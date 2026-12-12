import type { ProductionHistoryDayDto, ProductionHistoryDto, ProductionPlanDto } from '@pekarna/api-client';

/** Jeden řádek tabulky plánu: čísla z API beze změny + historie stejného výrobku. */
export interface PlanRow {
  productId: string;
  name: string;
  unit: string;
  ordered: number;
  orderedAfterCutoff: number;
  buffer: number;
  bufferHint: string;
  toBake: number;
  onBakeDay: boolean;
  /** Jeden záznam pro každý den z `historyDates` (stejné pořadí); null = výrobek v historii chybí. */
  history: (ProductionHistoryDayDto | null)[];
}

export interface PlanView {
  date: string;
  open: boolean;
  locked: boolean;
  cutoffAt: string;
  /** Dny historie, nejnovější první (prázdné, když se historii nepodařilo načíst). */
  historyDates: string[];
  historyAvailable: boolean;
  rows: PlanRow[];
  /** Počet výrobků, u kterých přibyly objednávky po uzávěrce (poznámka nad tabulkou). */
  afterCutoffProducts: number;
}

/** Nezlomitelná mezera: „15 %“ ani „5 ks“ se nerozdělí na dva řádky. */
const NBSP = '\u00a0';

/** Jak je rezerva u výrobku nastavená (popisek pod číslem rezervy; platí větší z hodnot, viz API `buffer`). */
export function bufferHint(bufferPcs: number, bufferPct: number, unit: string): string {
  const pct = Math.round(bufferPct * 100);
  if (bufferPcs > 0 && pct > 0) {
    return `větší z ${bufferPcs}${NBSP}${unit}, ${pct}${NBSP}%`;
  }
  if (bufferPcs > 0) {
    return `${bufferPcs}${NBSP}${unit}`;
  }
  if (pct > 0) {
    return `${pct}${NBSP}%`;
  }
  return 'bez rezervy';
}

/**
 * Spojí plán a historii do řádků tabulky. Nic nepřepočítává: rezerva a „napéct“ jsou hodnoty
 * z API (`buffer`, `toBake`), doménové pravidlo 5 platí jen na serveru.
 * Řádky a jejich pořadí určuje plán; výrobky jen z historie (dnes se nepečou) se nezobrazí.
 */
export function buildPlanView(plan: ProductionPlanDto, history: ProductionHistoryDto | null): PlanView {
  const historyDates = history?.dates ?? [];
  const historyById = new Map((history?.products ?? []).map((p) => [p.productId, p.days]));

  const rows = plan.products.map((p): PlanRow => {
    const days = historyById.get(p.productId);
    return {
      productId: p.productId,
      name: p.name,
      unit: p.unit,
      ordered: p.ordered,
      orderedAfterCutoff: p.orderedAfterCutoff,
      buffer: p.buffer,
      // V zavřený den a mimo den pečení je rezerva z API 0; nastavení výrobku by vedle nuly mátlo.
      bufferHint: plan.open && p.onBakeDay ? bufferHint(p.bufferPcs, p.bufferPct, p.unit) : 'nepeče se',
      toBake: p.toBake,
      onBakeDay: p.onBakeDay,
      history: historyDates.map((date) => days?.find((d) => d.date === date) ?? null),
    };
  });

  return {
    date: plan.date,
    open: plan.open,
    locked: plan.locked,
    cutoffAt: plan.cutoffAt,
    historyDates,
    historyAvailable: history !== null,
    rows,
    afterCutoffProducts: rows.filter((r) => r.orderedAfterCutoff > 0).length,
  };
}
