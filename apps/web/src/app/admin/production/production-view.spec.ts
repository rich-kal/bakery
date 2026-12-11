import type { ProductionHistoryDto, ProductionPlanDto } from '@pekarna/api-client';
import { addDays, formatDayLong, formatDayShort, formatInstant, isCalendarDate } from './dates';
import { bufferHint, buildPlanView } from './production-view';

const plan: ProductionPlanDto = {
  date: '2026-12-12',
  open: true,
  locked: true,
  cutoffAt: '2026-12-11T13:00:00.000Z',
  products: [
    {
      productId: 'a',
      name: 'Chléb',
      unit: 'ks',
      onBakeDay: true,
      ordered: 18,
      orderedAfterCutoff: 2,
      bufferPcs: 5,
      bufferPct: 0,
      buffer: 5,
      toBake: 23,
    },
    {
      productId: 'b',
      name: 'Rohlík',
      unit: 'ks',
      onBakeDay: true,
      ordered: 0,
      orderedAfterCutoff: 0,
      bufferPcs: 0,
      bufferPct: 0.1,
      buffer: 0,
      toBake: 0,
    },
  ],
};

const history: ProductionHistoryDto = {
  date: '2026-12-12',
  dates: ['2026-12-05', '2026-11-28'],
  products: [
    // Pořadí dnů v API odpovídá `dates`, ale spojení nesmí na pořadí záviset.
    {
      productId: 'a',
      name: 'Chléb',
      unit: 'ks',
      days: [
        { date: '2026-11-28', ordered: 14, pickedUp: 14, noShow: 0 },
        { date: '2026-12-05', ordered: 17, pickedUp: 16, noShow: 1 },
      ],
    },
    // Výrobek jen v historii (ten den se nepeče) do plánu nepatří.
    { productId: 'x', name: 'Vánočka', unit: 'ks', days: [] },
  ],
};

describe('buildPlanView', () => {
  it('převezme čísla z plánu beze změny a v pořadí plánu', () => {
    const view = buildPlanView(plan, history);

    expect(view.rows.map((r) => [r.name, r.ordered, r.buffer, r.toBake])).toEqual([
      ['Chléb', 18, 5, 23],
      ['Rohlík', 0, 0, 0],
    ]);
    expect(view.locked).toBe(true);
    expect(view.afterCutoffProducts).toBe(1);
  });

  it('přiřadí historii k výrobku podle dne; chybějící výrobek = null', () => {
    const view = buildPlanView(plan, history);

    expect(view.historyDates).toEqual(['2026-12-05', '2026-11-28']);
    expect(view.rows[0]!.history.map((d) => d?.ordered)).toEqual([17, 14]);
    expect(view.rows[1]!.history).toEqual([null, null]);
    expect(view.rows.some((r) => r.productId === 'x')).toBe(false);
  });

  it('zavřený den: popisek rezervy „nepeče se“ místo nastavení výrobku', () => {
    const view = buildPlanView({ ...plan, open: false }, history);

    expect(view.rows.map((r) => [r.buffer, r.bufferHint])).toEqual([
      [5, 'nepeče se'],
      [0, 'nepeče se'],
    ]);
  });

  it('bez historie: žádné sloupce, historyAvailable false', () => {
    const view = buildPlanView(plan, null);

    expect(view.historyAvailable).toBe(false);
    expect(view.historyDates).toEqual([]);
    expect(view.rows[0]!.history).toEqual([]);
  });
});

describe('bufferHint', () => {
  it('popíše nastavení rezervy', () => {
    expect(bufferHint(5, 0, 'ks')).toBe('5\u00a0ks');
    expect(bufferHint(0, 0.1, 'ks')).toBe('10\u00a0%');
    expect(bufferHint(20, 0.15, 'bochník')).toBe('větší z 20\u00a0bochník, 15\u00a0%');
    expect(bufferHint(0, 0, 'ks')).toBe('bez rezervy');
  });
});

describe('dates', () => {
  it('posun o den přes konec měsíce, roku i změnu času', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-03-28', 1)).toBe('2026-03-29');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(addDays('2026-10-25', -1)).toBe('2026-10-24');
  });

  it('kontrola kalendářního data', () => {
    expect(isCalendarDate('2026-12-12')).toBe(true);
    expect(isCalendarDate('2026-02-30')).toBe(false);
    expect(isCalendarDate('12.12.2026')).toBe(false);
    expect(isCalendarDate('')).toBe(false);
  });

  it('formáty česky; okamžik uzávěrky v Europe/Prague i v zimě a v létě', () => {
    expect(formatDayLong('2026-12-12')).toBe('sobota 12. 12. 2026');
    expect(formatDayShort('2026-12-05')).toBe('5. 12.');
    expect(formatInstant('2026-12-11T13:00:00.000Z')).toBe('pá 11. 12. 14:00');
    expect(formatInstant('2026-07-09T12:00:00.000Z')).toBe('čt 9. 7. 14:00');
  });
});
