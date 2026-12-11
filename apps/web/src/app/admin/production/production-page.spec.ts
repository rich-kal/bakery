import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import {
  AuthService,
  ProductionService,
  type ProductionHistoryDto,
  type ProductionItemDto,
  type ProductionPlanDto,
} from '@pekarna/api-client';
import { Observable, of, throwError } from 'rxjs';
import { ProductionPage } from './production-page';

function item(overrides: Partial<ProductionItemDto> = {}): ProductionItemDto {
  return {
    productId: 'p-rohlik',
    name: 'Rohlík',
    unit: 'ks',
    onBakeDay: true,
    ordered: 77,
    orderedAfterCutoff: 0,
    bufferPcs: 20,
    bufferPct: 0.15,
    buffer: 20,
    toBake: 97,
    ...overrides,
  };
}

function plan(overrides: Partial<ProductionPlanDto> = {}): ProductionPlanDto {
  return {
    date: '2026-12-12',
    open: true,
    locked: false,
    cutoffAt: '2026-12-11T13:00:00.000Z',
    products: [item()],
    ...overrides,
  };
}

const history: ProductionHistoryDto = {
  date: '2026-12-12',
  dates: ['2026-12-05', '2026-11-28'],
  products: [
    {
      productId: 'p-rohlik',
      name: 'Rohlík',
      unit: 'ks',
      days: [
        { date: '2026-12-05', ordered: 79, pickedUp: 79, noShow: 0 },
        { date: '2026-11-28', ordered: 93, pickedUp: 87, noShow: 6 },
      ],
    },
  ],
};

interface Setup {
  plan?: Observable<ProductionPlanDto>;
  history?: Observable<ProductionHistoryDto>;
  datum?: string;
}

async function render(setup: Setup = {}) {
  const getProductionPlan = vi.fn(() => setup.plan ?? of(plan()));
  const getProductionHistory = vi.fn(() => setup.history ?? of(history));
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: ProductionService, useValue: { getProductionPlan, getProductionHistory } },
      { provide: AuthService, useValue: {} },
    ],
  });
  const fixture = TestBed.createComponent(ProductionPage);
  if (setup.datum !== undefined) {
    fixture.componentRef.setInput('datum', setup.datum);
  }
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, getProductionPlan, getProductionHistory };
}

function cell(row: Element, col: string): string {
  return row.querySelector(`[data-col="${col}"]`)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

describe('ProductionPage', () => {
  it('bez ?datum= se ptá API na výchozí den (zítra) a ukáže den z odpovědi', async () => {
    const { el, getProductionPlan, getProductionHistory } = await render();

    expect(getProductionPlan).toHaveBeenCalledWith({ date: undefined });
    expect(getProductionHistory).toHaveBeenCalledWith({ date: undefined });
    expect(el.querySelector('h1')?.textContent).toContain('sobota 12. 12. 2026');
  });

  it('s ?datum= načte plán a historii na ten den', async () => {
    const { getProductionPlan, getProductionHistory } = await render({ datum: '2026-12-14' });

    expect(getProductionPlan).toHaveBeenCalledWith({ date: '2026-12-14' });
    expect(getProductionHistory).toHaveBeenCalledWith({ date: '2026-12-14' });
  });

  it('zobrazí objednáno, rezervu a napéct přesně z API (web nic nepřepočítává)', async () => {
    // Záměrně „nesedí“ s pravidlem: web musí ukázat hodnoty z API, ne vlastní výpočet.
    const { el } = await render({ plan: of(plan({ products: [item({ ordered: 10, buffer: 3, toBake: 99 })] })) });

    const row = el.querySelector('tbody tr')!;
    expect(row.querySelector('th[scope="row"]')?.textContent).toContain('Rohlík');
    expect(cell(row, 'ordered')).toBe('10');
    expect(cell(row, 'buffer')).toMatch(/^3 /);
    expect(cell(row, 'to-bake')).toMatch(/^99\s*ks$/);
  });

  it('napéct je největší číslo řádku', async () => {
    const { el } = await render();

    const toBake = el.querySelector('[data-col="to-bake"] span')!;
    expect(toBake.className).toContain('text-4xl');
    expect(toBake.className).toContain('font-extrabold');
  });

  it('historie: sloupec pro každý den, objednáno / vyzvednuto / nevyzvednuto', async () => {
    const { el } = await render();

    const dayHeaders = [...el.querySelectorAll('thead th[scope="col"]')].map((th) => th.textContent?.trim());
    expect(dayHeaders).toEqual(['Výrobek', 'Objednáno', 'Rezerva', 'Napéct', '5. 12.', '28. 11.']);
    expect(el.querySelector('thead th[scope="colgroup"]')?.getAttribute('colspan')).toBe('2');
    const days = [...el.querySelectorAll('tbody [data-col="history"]')].map((td) =>
      td.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(days).toEqual([
      'objednáno 79/, vyzvednuto 79/, nevyzvednuto 0',
      'objednáno 93/, vyzvednuto 87/, nevyzvednuto 6',
    ]);
  });

  it('výrobek bez historie má pomlčky; selhání historie plán nezablokuje', async () => {
    const { el } = await render({ history: throwError(() => new HttpErrorResponse({ status: 500 })) });

    expect(el.querySelector('[data-testid="plan-table"]')).not.toBeNull();
    expect(el.querySelectorAll('[data-col="history"]')).toHaveLength(0);
    expect(el.textContent).toContain('Historii se nepodařilo načíst');
  });

  it('před uzávěrkou: bez štítku, s časem uzávěrky v Europe/Prague', async () => {
    const { el } = await render();

    expect(el.querySelector('[data-testid="locked-badge"]')).toBeNull();
    expect(el.querySelector('[data-testid="open-note"]')?.textContent).toContain('pá 11. 12. 14:00');
  });

  it('po uzávěrce: štítek „Plán uzamčen“ a zvýrazněný výrobek s objednávkami po uzávěrce', async () => {
    const { el } = await render({
      plan: of(
        plan({
          locked: true,
          products: [
            item({ productId: 'p-chleb', name: 'Chléb', ordered: 18, orderedAfterCutoff: 2, buffer: 5, toBake: 23 }),
            item(),
          ],
        }),
      ),
    });

    expect(el.querySelector('[data-testid="locked-badge"]')?.textContent?.trim()).toBe('Plán uzamčen');
    expect(el.querySelector('[data-testid="open-note"]')).toBeNull();
    expect(el.querySelector('[data-testid="after-cutoff-note"]')).not.toBeNull();
    const rows = [...el.querySelectorAll('tbody tr')];
    const chleb = rows[0]!;
    const rohlik = rows[1]!;
    expect(chleb.getAttribute('data-after-cutoff')).toBe('true');
    expect(chleb.className).toContain('bg-warn-surface');
    expect(cell(chleb, 'after-cutoff')).toBe('z toho 2 po uzávěrce');
    expect(rohlik.getAttribute('data-after-cutoff')).toBeNull();
    expect(rohlik.querySelector('[data-col="after-cutoff"]')).toBeNull();
  });

  it('uzamčený plán bez objednávek po uzávěrce nemá poznámku ani zvýraznění', async () => {
    const { el } = await render({ plan: of(plan({ locked: true })) });

    expect(el.querySelector('[data-testid="locked-badge"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="after-cutoff-note"]')).toBeNull();
    expect(el.querySelector('[data-after-cutoff]')).toBeNull();
  });

  it('prázdný den: hláška místo tabulky', async () => {
    const { el } = await render({ plan: of(plan({ products: [] })) });

    expect(el.querySelector('[data-testid="plan-table"]')).toBeNull();
    expect(el.querySelector('[data-testid="empty-plan"]')?.textContent).toContain('není co péct');
  });

  it('zavřený den: upozornění, bez poznámky o objednávání', async () => {
    const { el } = await render({ plan: of(plan({ open: false, products: [] })) });

    expect(el.textContent).toContain('má pekárna zavřeno');
    expect(el.querySelector('[data-testid="open-note"]')).toBeNull();
  });

  it('výrobek mimo den pečení je označený a rezerva ukazuje 0 z API, ne nastavení výrobku', async () => {
    const { el } = await render({
      plan: of(plan({ products: [item({ onBakeDay: false, ordered: 3, buffer: 0, toBake: 3 })] })),
    });

    expect(el.querySelector('tbody th')?.textContent).toContain('ten den se nepeče');
    expect(cell(el.querySelector('tbody tr')!, 'buffer')).toBe('0 nepeče se');
  });

  it('tabulka je v kontejneru s vlastním vodorovným posunem (mobil)', async () => {
    const { el } = await render();

    expect(el.querySelector('[data-testid="plan-table"]')?.parentElement?.className).toContain('overflow-x-auto');
  });

  it('přepínání dne: odkazy na předchozí a další den', async () => {
    const { el } = await render({ datum: '2026-12-01', plan: of(plan({ date: '2026-12-01' })) });

    const links = [...el.querySelectorAll<HTMLAnchorElement>('nav a')].map((a) => a.getAttribute('href'));
    expect(links).toContain('/?datum=2026-11-30');
    expect(links).toContain('/?datum=2026-12-02');
  });

  it('výběr data v kalendáři naviguje na ?datum=', async () => {
    const { el } = await render();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

    const input = el.querySelector<HTMLInputElement>('input[type="date"]')!;
    expect(input.value).toBe('2026-12-12');
    input.value = '2026-12-24';
    input.dispatchEvent(new Event('change'));

    expect(navigate).toHaveBeenCalledWith([], { queryParams: { datum: '2026-12-24' } });
  });

  it('neplatné ?datum= API nevolá a ukáže českou chybu', async () => {
    const { el, getProductionPlan } = await render({ datum: '2026-02-30' });

    expect(getProductionPlan).not.toHaveBeenCalled();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Datum v adrese není platné');
  });

  it('chyba API: česká hláška a tlačítko Zkusit znovu, bez technických detailů', async () => {
    const { el } = await render({
      plan: throwError(() => new HttpErrorResponse({ status: 503, statusText: 'Service Unavailable' })),
    });

    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Plán výroby se nepodařilo načíst');
    expect(el.textContent).not.toMatch(/503|Service/);
  });

  it('401 u plánu: bez chybové hlášky (přesměrování dělá authInterceptor)', async () => {
    const { el } = await render({ plan: throwError(() => new HttpErrorResponse({ status: 401 })) });

    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector('[role="status"]')?.textContent).toContain('Přihlášení vypršelo');
  });

  it('401 u historie se nespolkne jako „historie nedostupná“', async () => {
    const { el } = await render({ history: throwError(() => new HttpErrorResponse({ status: 401 })) });

    expect(el.querySelector('[data-testid="plan-table"]')).toBeNull();
    expect(el.textContent).not.toContain('Historii se nepodařilo načíst');
    expect(el.textContent).toContain('Přihlášení vypršelo');
  });

  it('tlačítko Tisk otevře tisk prohlížeče', async () => {
    const { el } = await render();
    const print = vi.spyOn(window, 'print').mockImplementation(() => undefined);

    el.querySelector<HTMLButtonElement>('nav button')!.click();

    expect(print).toHaveBeenCalledOnce();
  });

  it('pro tisk: datum a čas tisku, ovládání skryté', async () => {
    const { el } = await render();

    expect(el.textContent).toMatch(/Vytištěno \d{1,2}\. \d{1,2}\. \d{4}/);
    expect(el.querySelector('nav')?.className).toContain('print:hidden');
  });
});
