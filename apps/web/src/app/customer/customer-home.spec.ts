import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  PublicService,
  type AvailabilityDto,
  type BakeryInfoDto,
  type CatalogDto,
  type CatalogProductDto,
  type CreatePublicOrderDto,
  type OrderCreatedDto,
  type OrderErrorDto,
} from '@pekarna/api-client';
import { Observable, Subject, of, throwError } from 'rxjs';
import { CustomerHome } from './customer-home';

const BAKERY: BakeryInfoDto = {
  name: 'Pekárna U Zlatého klasu',
  phone: '+420541000123',
  address: 'Pekařská 12, Brno',
  pickupSlots: [
    { id: '06:30-09:00', from: '06:30', to: '09:00', label: '6:30–9:00' },
    { id: '09:00-12:00', from: '09:00', to: '12:00', label: '9:00–12:00' },
  ],
  cutoffTime: '14:00',
  daysAhead: 7,
  closingTime: '17:00',
};

const AVAILABILITY: AvailabilityDto = {
  from: '2026-12-12',
  to: '2026-12-15',
  days: [
    { date: '2026-12-12', orderable: false, reason: 'AFTER_CUTOFF' },
    { date: '2026-12-13', orderable: false, reason: 'NOT_OPEN_WEEKDAY' },
    { date: '2026-12-14', orderable: true, reason: null },
    { date: '2026-12-15', orderable: true, reason: null },
  ],
};

const CHLEB: CatalogProductDto = {
  id: 'chleb',
  name: 'Chléb kmínový 1 kg',
  description: null,
  priceHalere: 5900,
  unit: 'ks',
  remaining: null,
};
const ROHLIK: CatalogProductDto = {
  id: 'rohlik',
  name: 'Rohlík',
  description: 'Tukový rohlík.',
  priceHalere: 400,
  unit: 'ks',
  remaining: null,
};
const KVASKOVY: CatalogProductDto = {
  id: 'kvas',
  name: 'Kváskový chléb',
  description: null,
  priceHalere: 8900,
  unit: 'ks',
  remaining: 3,
};
const VANOCKA: CatalogProductDto = {
  id: 'vanocka',
  name: 'Vánočka',
  description: null,
  priceHalere: 8900,
  unit: 'ks',
  remaining: 0,
};

function catalog(date: string, products: CatalogProductDto[] = [CHLEB, ROHLIK, KVASKOVY, VANOCKA]): CatalogDto {
  return { date, products };
}

function created(body: CreatePublicOrderDto): OrderCreatedDto {
  return {
    code: 'K7P2',
    cancelToken: 'secret',
    pickupDate: body.pickupDate,
    pickupSlot: body.pickupSlot,
    customerName: body.customerName,
    status: 'NEW',
    source: 'WEB',
    items: [
      {
        productId: 'chleb',
        name: 'Chléb kmínový 1 kg',
        quantity: 1,
        unit: 'ks',
        unitPriceHalere: 5900,
        totalHalere: 5900,
      },
      { productId: 'rohlik', name: 'Rohlík', quantity: 2, unit: 'ks', unitPriceHalere: 400, totalHalere: 800 },
    ],
    totalHalere: 6700,
  };
}

function apiError(status: number, body: OrderErrorDto): Observable<never> {
  return throwError(() => new HttpErrorResponse({ status, error: body }));
}

describe('CustomerHome (zákaznická objednávka)', () => {
  let fixture: ComponentFixture<CustomerHome>;
  let el: HTMLElement;
  let api: {
    getBakeryInfo: ReturnType<typeof vi.fn>;
    getAvailability: ReturnType<typeof vi.fn>;
    getCatalog: ReturnType<typeof vi.fn>;
    createPublicOrder: ReturnType<typeof vi.fn>;
  };

  async function render(): Promise<void> {
    TestBed.configureTestingModule({ providers: [{ provide: PublicService, useValue: api }] });
    fixture = TestBed.createComponent(CustomerHome);
    el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
  }

  async function stable(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function product(name: string): HTMLElement {
    const li = el.querySelector<HTMLElement>(`li[data-product="${name}"]`);
    expect(li, `výrobek ${name}`).not.toBeNull();
    return li!;
  }

  function plus(name: string): HTMLButtonElement {
    return product(name).querySelector<HTMLButtonElement>('button[aria-label^="Přidat"]')!;
  }

  async function add(name: string, times = 1): Promise<void> {
    for (let i = 0; i < times; i++) plus(name).click();
    await stable();
  }

  function radio(name: 'pickupDate' | 'pickupSlot', labelText: string): HTMLInputElement {
    const input = [...el.querySelectorAll<HTMLInputElement>(`input[name="${name}"]`)].find((i) =>
      i.closest('label')?.textContent?.includes(labelText),
    );
    expect(input, `volba ${labelText}`).toBeDefined();
    return input!;
  }

  async function type(id: string, value: string): Promise<void> {
    const input = el.querySelector<HTMLInputElement>(`#${id}`)!;
    input.value = value;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('blur'));
    await stable();
  }

  async function fillValidOrder(): Promise<void> {
    radio('pickupSlot', '6:30–9:00').click();
    await add('Rohlík', 2);
    await add('Chléb kmínový 1 kg');
    await type('customerName', 'Jana Nováková');
    await type('phone', '777 123 456');
    el.querySelector<HTMLInputElement>('input[type="checkbox"]')!.click();
    await stable();
  }

  function submitButton(): HTMLButtonElement {
    return el.querySelector<HTMLButtonElement>('button[type="submit"]')!;
  }

  /** Tlačítka jsou `aria-disabled` (zůstanou zaměřitelná a čtečka přečte nápovědu), ne `disabled`. */
  function ariaDisabled(button: HTMLButtonElement): boolean {
    expect(button.disabled).toBe(false);
    return button.getAttribute('aria-disabled') === 'true';
  }

  function text(selector: string): string | undefined {
    return el.querySelector(selector)?.textContent?.replace(/\s+/g, ' ').trim();
  }

  beforeEach(() => {
    api = {
      getBakeryInfo: vi.fn(() => of(BAKERY)),
      getAvailability: vi.fn(() => of(AVAILABILITY)),
      getCatalog: vi.fn(({ date }: { date: string }) => of(catalog(date))),
      createPublicOrder: vi.fn(({ body }: { body: CreatePublicOrderDto }) => of(created(body))),
    };
  });

  describe('výběr dne → katalog', () => {
    it('nabídne jen objednatelné dny a předvybere nejbližší, pro něj načte pečivo', async () => {
      await render();

      const days = [...el.querySelectorAll<HTMLInputElement>('input[name="pickupDate"]')];
      expect(days.map((d) => d.closest('label')?.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
        'Pondělí 14. 12.',
        'Úterý 15. 12.',
      ]);
      expect(days[0]!.checked).toBe(true);
      expect(api.getCatalog).toHaveBeenCalledExactlyOnceWith({ date: '2026-12-14' });
      expect(product('Rohlík').textContent).toContain('4\u00a0Kč');
    });

    it('zítřek (availability.from) označí jako „Zítra“', async () => {
      api.getAvailability.mockReturnValue(
        of({ ...AVAILABILITY, days: [{ date: '2026-12-12', orderable: true, reason: null }] }),
      );
      await render();

      expect(radio('pickupDate', 'Zítra').checked).toBe(true);
    });

    it('jiný den načte katalog pro ten den a ponechá vybrané kusy', async () => {
      await render();
      await add('Rohlík', 2);

      radio('pickupDate', '15. 12.').click();
      await stable();

      expect(api.getCatalog).toHaveBeenLastCalledWith({ date: '2026-12-15' });
      expect(product('Rohlík').querySelector('[aria-live]')?.textContent).toContain('2');
    });

    it('když nejde objednat žádný den, ukáže telefon na pekárnu místo formuláře', async () => {
      api.getAvailability.mockReturnValue(of({ ...AVAILABILITY, days: AVAILABILITY.days.slice(0, 2) }));
      await render();

      expect(el.querySelector('form')).toBeNull();
      expect(el.textContent).toContain('541 000 123');
      expect(api.getCatalog).not.toHaveBeenCalled();
    });
  });

  describe('pečivo a součet', () => {
    it('počítá průběžný součet v Kč z haléřů', async () => {
      await render();
      await add('Rohlík', 2);
      await add('Chléb kmínový 1 kg');

      expect(text('[data-testid="total"]')).toBe('67 Kč');
    });

    it('u výrobku s limitem ukáže „zbývá X ks“ a nedovolí přidat víc', async () => {
      await render();
      await add('Kváskový chléb', 5);

      expect(product('Kváskový chléb').querySelector('[data-testid="remaining"]')?.textContent).toBe('zbývá 3 ks');
      expect(product('Kváskový chléb').querySelector('[aria-live]')?.textContent).toContain('3');
      expect(ariaDisabled(plus('Kváskový chléb'))).toBe(true);
    });

    it('u šedého „+“ vysvětlí, že víc už nezbývá (napojené přes aria-describedby)', async () => {
      await render();
      await add('Kváskový chléb', 2);
      expect(ariaDisabled(plus('Kváskový chléb'))).toBe(false);
      expect(product('Kváskový chléb').querySelector('[data-testid="limit"]')).toBeNull();

      await add('Kváskový chléb');

      const button = plus('Kváskový chléb');
      const hint = el.querySelector(`#${button.getAttribute('aria-describedby')}`);
      expect(hint?.textContent?.trim()).toBe('Víc už nezbývá.');
    });

    it('vyprodaný výrobek nejde přidat a „+“ odkazuje na „Vyprodáno“', async () => {
      await render();
      await add('Vánočka');

      expect(product('Vánočka').querySelector('[aria-live]')?.textContent).toContain('0');
      expect(ariaDisabled(plus('Vánočka'))).toBe(true);
      expect(el.querySelector(`#${plus('Vánočka').getAttribute('aria-describedby')}`)?.textContent?.trim()).toBe(
        'Vyprodáno',
      );
    });
  });

  describe('formulář', () => {
    it('odeslat je zakázané, dokud chybí pečivo nebo kontakt; chyby se ukážou u polí', async () => {
      await render();
      expect(ariaDisabled(submitButton())).toBe(true);
      expect(submitButton().getAttribute('aria-describedby')).toBe('missing-hint');
      expect(text('#missing-hint')).toContain('pečivo');

      await type('customerName', '   ');
      await type('phone', '12345');

      expect(text('#customerName-error')).toBe('Vyplňte prosím jméno.');
      expect(text('#phone-error')).toContain('Telefon není správně');
      expect(el.querySelector('#phone')?.getAttribute('aria-invalid')).toBe('true');
      expect(ariaDisabled(submitButton())).toBe(true);
      expect(api.createPublicOrder).not.toHaveBeenCalled();
    });

    it('klik na neúplnou objednávku ukáže všechny chyby a přesune focus na první (výdejní okno)', async () => {
      await render();

      submitButton().click();
      await stable();

      expect(api.createPublicOrder).not.toHaveBeenCalled();
      expect(text('#slot-error')).toBe('Vyberte prosím čas vyzvednutí.');
      expect(text('#products-error')).toContain('aspoň jedno pečivo');
      expect(text('#customerName-error')).toBe('Vyplňte prosím jméno.');
      expect(text('#phone-error')).toBe('Vyplňte prosím telefon.');
      expect(text('#consent-error')).toBeDefined();
      expect(document.activeElement).toBe(radio('pickupSlot', '6:30–9:00'));
      expect(radio('pickupSlot', '6:30–9:00').getAttribute('aria-describedby')).toBe('slot-error');
    });

    it('focus po kliku jde na první chybu v pořadí: pečivo, pak pole', async () => {
      await render();
      radio('pickupSlot', '6:30–9:00').click();
      await stable();

      submitButton().click();
      await stable();
      expect(document.activeElement?.id).toBe('products-title');

      await add('Rohlík');
      submitButton().click();
      await stable();
      expect(document.activeElement?.id).toBe('customerName');
      expect(text('#products-error')).toBeUndefined();
    });

    it('e-mail bez domény s tečkou (a@b) je chyba u pole', async () => {
      await render();

      await type('email', 'a@b');
      expect(text('#email-error')).toContain('E-mail není správně');
      await type('email', 'jana@example.cz');
      expect(text('#email-error')).toBeUndefined();
      await type('email', '');
      expect(text('#email-error')).toBeUndefined();
    });

    it('honeypot je skrytý pro lidi i čtečky a mimo pořadí Tabu', async () => {
      await render();

      const honeypot = el.querySelector<HTMLInputElement>('#website')!;
      expect(honeypot.tabIndex).toBe(-1);
      expect(honeypot.closest('[aria-hidden="true"]')).not.toBeNull();
    });

    it('telefon má inputmode="tel" a pole mají popisky', async () => {
      await render();

      expect(el.querySelector('#phone')?.getAttribute('inputmode')).toBe('tel');
      for (const id of ['customerName', 'phone', 'email']) {
        expect(el.querySelector(`label[for="${id}"]`), id).not.toBeNull();
      }
    });
  });

  describe('odeslání', () => {
    it('úspěch: pošle objednávku a ukáže velký kód, shrnutí, uzávěrku a kontakt', async () => {
      await render();
      await fillValidOrder();
      expect(ariaDisabled(submitButton())).toBe(false);

      submitButton().click();
      await stable();

      expect(api.createPublicOrder).toHaveBeenCalledExactlyOnceWith({
        body: {
          pickupDate: '2026-12-14',
          pickupSlot: '06:30-09:00',
          items: [
            { productId: 'chleb', quantity: 1 },
            { productId: 'rohlik', quantity: 2 },
          ],
          customerName: 'Jana Nováková',
          phone: '777 123 456',
          consent: true,
        },
      });
      expect(text('[data-testid="order-code"]')).toBe('K7P2');
      expect(el.querySelector('[data-testid="order-code"]')?.getAttribute('aria-hidden')).toBe('true');
      expect(text('[data-testid="order-code-spelled"]')).toBe('Kód rezervace: K 7 P 2');
      expect(text('[data-testid="order-total"]')).toBe('67 Kč');
      expect(el.textContent).toContain('Pondělí 14. 12., 6:30–9:00');
      expect(el.textContent).toContain('2× Rohlík');
      expect(text('[data-testid="cutoff"]')).toContain('neděle 13. 12., 14:00');
      expect(el.textContent).toContain('541 000 123');
      expect(el.querySelector('form')).toBeNull();
    });

    it('dvojklik pošle objednávku jen jednou', async () => {
      const pending = new Subject<OrderCreatedDto>();
      api.createPublicOrder.mockReturnValue(pending);
      await render();
      await fillValidOrder();

      submitButton().click();
      submitButton().click();
      await stable();

      expect(api.createPublicOrder).toHaveBeenCalledOnce();
      expect(ariaDisabled(submitButton())).toBe(true);
      expect(submitButton().textContent?.trim()).toBe('Odesílám…');
    });

    it('chyba kapacity: česká hláška s názvem a zbývajícími kusy, obnoví katalog a upraví počet', async () => {
      api.createPublicOrder.mockReturnValue(
        apiError(409, {
          statusCode: 409,
          code: 'CAPACITY_EXCEEDED',
          message: 'Not enough',
          details: { productId: 'rohlik', productName: 'Rohlík', remaining: 1, requested: 2 },
        }),
      );
      await render();
      await fillValidOrder();
      api.getCatalog.mockImplementation(({ date }: { date: string }) =>
        of(catalog(date, [CHLEB, { ...ROHLIK, remaining: 1 }])),
      );

      submitButton().click();
      await stable();

      expect(text('[data-testid="order-failure"]')).toContain('Rohlík: zbývá už jen 1 ks.');
      expect(api.getCatalog).toHaveBeenCalledTimes(2);
      expect(product('Rohlík').querySelector('[aria-live]')?.textContent).toContain('1');
      expect(text('[data-testid="total"]')).toBe('63 Kč');
      expect(el.querySelector('[data-testid="order-code"]')).toBeNull();
    });

    it('rate limit a výpadek sítě ukážou srozumitelnou hlášku bez technických detailů', async () => {
      api.createPublicOrder.mockReturnValue(
        apiError(429, { statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'ThrottlerException' }),
      );
      await render();
      await fillValidOrder();

      submitButton().click();
      await stable();
      expect(text('[data-testid="order-failure"]')).toContain('Zkuste to prosím za minutu');

      api.createPublicOrder.mockReturnValue(throwError(() => new HttpErrorResponse({ status: 0 })));
      submitButton().click();
      await stable();
      expect(text('[data-testid="order-failure"]')).toContain('541 000 123');
      expect(text('[data-testid="order-failure"]')).not.toMatch(/http|error|status/i);
    });

    it('chybová hláška zmizí, když zákazník objednávku upraví', async () => {
      api.createPublicOrder.mockReturnValue(
        apiError(429, { statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'ThrottlerException' }),
      );
      await render();
      await fillValidOrder();
      submitButton().click();
      await stable();
      expect(el.querySelector('[data-testid="order-failure"]')).not.toBeNull();

      await add('Rohlík');
      expect(el.querySelector('[data-testid="order-failure"]')).toBeNull();

      submitButton().click();
      await stable();
      expect(el.querySelector('[data-testid="order-failure"]')).not.toBeNull();
      await type('customerName', 'Jana Nová');
      expect(el.querySelector('[data-testid="order-failure"]')).toBeNull();
    });

    it('po chybě kapacity hláška zůstane, i když se katalog obnoví a počet ořízne', async () => {
      api.createPublicOrder.mockReturnValue(
        apiError(409, {
          statusCode: 409,
          code: 'CAPACITY_EXCEEDED',
          message: 'Not enough',
          details: { productId: 'rohlik', productName: 'Rohlík', remaining: 1, requested: 2 },
        }),
      );
      await render();
      await fillValidOrder();

      submitButton().click();
      await stable();

      expect(text('[data-testid="order-failure"]')).toContain('Rohlík');
    });
  });
});
