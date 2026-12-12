import { HttpErrorResponse } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService, PickupService, type PickupListDto, type PickupOrderDto } from '@pekarna/api-client';
import { Observable, Subject, of, throwError } from 'rxjs';
import { PICKUP_CLOCK, PickupPage, REFRESH_EVERY_TICKS, TICK_MS, errorText } from './pickup-page';

function order(overrides: Partial<PickupOrderDto> = {}): PickupOrderDto {
  return {
    id: 'o-jana',
    code: 'K7P2',
    customerName: 'Jana Nováková',
    phone: '+420 777 123 456',
    pickupDate: '2026-12-11',
    pickupSlot: '09:00-12:00',
    items: [
      { name: 'Rohlík', unit: 'ks', quantity: 6 },
      { name: 'Chléb kmínový 1 kg', unit: 'ks', quantity: 1 },
    ],
    totalHalere: 9300,
    status: 'NEW',
    source: 'WEB',
    pickedUpAt: null,
    ...overrides,
  };
}

const petr = order({
  id: 'o-petr',
  code: 'M3XA',
  customerName: 'Petr Šťastný',
  phone: '602 987 654',
  pickupSlot: '06:30-09:00',
});
const eva = order({
  id: 'o-eva',
  code: 'R4TW',
  customerName: 'Eva Malá',
  phone: '731 555 222',
  pickupSlot: '14:00-17:00',
});

function list(orders: PickupOrderDto[] = [petr, order(), eva]): PickupListDto {
  return { date: '2026-12-11', orders };
}

function conflict(details: Record<string, unknown>): HttpErrorResponse {
  return new HttpErrorResponse({
    status: 409,
    error: { statusCode: 409, code: 'INVALID_TRANSITION', message: 'x', details },
  });
}

interface Setup {
  lists?: PickupListDto[];
  markPickedUp?: (p: { id: string }) => Observable<PickupOrderDto>;
  undoPickedUp?: (p: { id: string }) => Observable<PickupOrderDto>;
  /** Vlastní odpovědi na načtení seznamu (jinak `lists` postupně). */
  getPickupList?: () => Observable<PickupListDto>;
  /** Teď: 10:00 v Praze (okno 9:00–12:00 probíhá). */
  now?: string;
}

async function render(setup: Setup = {}) {
  const lists = setup.lists ?? [list()];
  let call = 0;
  const getPickupList = vi.fn(setup.getPickupList ?? (() => of(lists[Math.min(call++, lists.length - 1)]!)));
  const markPickedUp = vi.fn(
    setup.markPickedUp ??
      ((p: { id: string }) =>
        of({ ...findOrder(lists[0]!, p.id), status: 'PICKED_UP' as const, pickedUpAt: '2026-12-11T09:00:00Z' })),
  );
  const undoPickedUp = vi.fn(
    setup.undoPickedUp ??
      ((p: { id: string }) => of({ ...findOrder(lists[0]!, p.id), status: 'NEW' as const, pickedUpAt: null })),
  );
  TestBed.configureTestingModule({
    providers: [
      provideRouter([]),
      { provide: PickupService, useValue: { getPickupList, markPickedUp, undoPickedUp } },
      { provide: AuthService, useValue: {} },
      { provide: PICKUP_CLOCK, useValue: () => new Date(setup.now ?? '2026-12-11T09:00:00Z') },
    ],
  });
  const fixture = TestBed.createComponent(PickupPage);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  const search = el.querySelector<HTMLInputElement>('[data-testid="pickup-search"]')!;

  async function type(text: string) {
    search.value = text;
    search.dispatchEvent(new Event('input'));
    await fixture.whenStable();
  }
  async function enter() {
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await fixture.whenStable();
  }
  /** Klepnutí prstem/myší (`detail: 1`); `keyboard` = aktivace z klávesnice (`detail: 0`). */
  async function click(button: Element | null, keyboard = false) {
    button!.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: keyboard ? 0 : 1 }));
    await fixture.whenStable();
  }
  const card = (code: string) => el.querySelector<HTMLElement>(`[data-order="${code}"]`);
  const codes = () => [...el.querySelectorAll('[data-order]')].map((c) => c.getAttribute('data-order'));
  const text = (sel: string) => el.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  return { fixture, el, search, type, enter, click, card, codes, text, getPickupList, markPickedUp, undoPickedUp };
}

function findOrder(l: PickupListDto, id: string): PickupOrderDto {
  return l.orders.find((o) => o.id === id)!;
}

describe('PickupPage', () => {
  it('načte dnešní výdej (výchozí den API) a ukáže souhrn', async () => {
    const { getPickupList, text } = await render();

    expect(getPickupList).toHaveBeenCalledWith({ date: undefined });
    expect(text('h1')).toContain('dnes');
    expect(text('[data-testid="summary-picked"]')).toBe('0');
    expect(text('[data-testid="summary-remaining"]')).toBe('3');
  });

  it('probíhající okno je nahoře a zvýrazněné, dřívější okno na konci', async () => {
    const { el } = await render();

    const sections = [...el.querySelectorAll('section[data-slot]')];
    expect(sections.map((s) => [s.getAttribute('data-slot'), s.getAttribute('data-timing')])).toEqual([
      ['09:00-12:00', 'current'],
      ['14:00-17:00', 'upcoming'],
      ['06:30-09:00', 'past'],
    ]);
    expect(sections[0]?.querySelector('h2')?.textContent).toContain('Teď');
  });

  it('karta ukáže kód velkým písmem, jméno, telefon, položky, cenu a stav', async () => {
    const { card } = await render();

    const c = card('K7P2')!;
    const code = c.querySelector('[data-testid="order-code"]')!;
    expect(code.textContent?.trim()).toBe('K7P2');
    expect(code.className).toContain('text-4xl');
    const t = c.textContent!.replace(/\s+/g, ' ');
    expect(t).toContain('Jana Nováková');
    expect(t).toContain('+420 777 123 456');
    expect(t).toContain('6 ks Rohlík');
    expect(t).toContain('Chléb kmínový 1 kg');
    expect(t).toContain('Celkem 93 Kč'); // \s+ výše nahradilo i nezlomitelné mezery
    expect(c.querySelector('[data-testid="order-status"]')?.textContent).toContain('Čeká na vyzvednutí');
  });

  it('vyhledávací pole má po načtení focus', async () => {
    const { search } = await render();
    expect(document.activeElement === search || search.ownerDocument.activeElement === search).toBe(true);
  });

  describe('hledání', () => {
    it('podle kódu malými písmeny', async () => {
      const { type, codes } = await render();
      await type('m3xa');
      expect(codes()).toEqual(['M3XA']);
    });

    it('podle jména bez diakritiky', async () => {
      const { type, codes } = await render();
      await type('stastny');
      expect(codes()).toEqual(['M3XA']);
      await type('novakova');
      expect(codes()).toEqual(['K7P2']);
    });

    it('podle části telefonu s mezerou', async () => {
      const { type, codes } = await render();
      await type('777 12');
      expect(codes()).toEqual(['K7P2']);
      await type('602987');
      expect(codes()).toEqual(['M3XA']);
    });

    it('bez shody ukáže hlášku, souhrn zůstane za celý den', async () => {
      const { type, codes, text } = await render();
      await type('xyz');
      expect(codes()).toEqual([]);
      expect(text('[data-testid="pickup-no-match"]')).toContain('xyz');
      expect(text('[data-testid="summary-remaining"]')).toBe('3');
    });
  });

  describe('vyzvednutí', () => {
    it('po klepnutí se stav i souhrn změní hned, ještě před odpovědí API', async () => {
      const response = new Subject<PickupOrderDto>();
      const { card, click, text, markPickedUp, fixture } = await render({ markPickedUp: () => response });

      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));

      expect(markPickedUp).toHaveBeenCalledWith({ id: 'o-jana' });
      expect(card('K7P2')!.getAttribute('data-status')).toBe('PICKED_UP');
      expect(text('[data-testid="summary-picked"]')).toBe('1');
      expect(text('[data-testid="summary-remaining"]')).toBe('2');
      expect(card('K7P2')!.querySelector<HTMLButtonElement>('[data-testid="undo-button"]')!.disabled).toBe(true);

      response.next(order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T09:05:00Z' }));
      response.complete();
      await fixture.whenStable();

      expect(card('K7P2')!.querySelector('[data-testid="order-status"]')?.textContent?.replace(/\s+/g, ' ')).toContain(
        'Vyzvednuto v 10:05',
      );
      expect(text('[data-testid="pickup-announce"]')).toContain('K7P2 (Jana Nováková) vyzvednuto');
      expect(card('K7P2')!.querySelector<HTMLButtonElement>('[data-testid="undo-button"]')!.disabled).toBe(false);
    });

    it('tlačítko Vyzvednuto je celé šířky a aspoň 56 px vysoké (min-h-14)', async () => {
      const { card } = await render();
      const button = card('K7P2')!.querySelector('[data-testid="pickup-button"]')!;
      expect(button.className).toContain('w-full');
      expect(button.className).toContain('min-h-14');
      expect(button.getAttribute('aria-label')).toBe('Vyzvednuto: K7P2, Jana Nováková');
    });

    it('nevyzvednutá (NO_SHOW) nemá tlačítko', async () => {
      const { card } = await render({ lists: [list([order({ status: 'NO_SHOW' })])] });
      expect(card('K7P2')!.querySelector('button')).toBeNull();
      expect(card('K7P2')!.textContent).toContain('Nevyzvednuto');
    });
  });

  describe('vrácení', () => {
    it('Vrátit převede vyzvednutou zpět mezi čekající', async () => {
      const picked = order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T08:30:00Z' });
      const { card, click, text, undoPickedUp } = await render({ lists: [list([picked, eva])] });
      expect(text('[data-testid="summary-picked"]')).toBe('1');

      await click(card('K7P2')!.querySelector('[data-testid="undo-button"]'));

      expect(undoPickedUp).toHaveBeenCalledWith({ id: 'o-jana' });
      expect(card('K7P2')!.getAttribute('data-status')).toBe('NEW');
      expect(card('K7P2')!.querySelector('[data-testid="pickup-button"]')).not.toBeNull();
      expect(text('[data-testid="summary-picked"]')).toBe('0');
      expect(text('[data-testid="summary-remaining"]')).toBe('2');
      expect(text('[data-testid="pickup-announce"]')).toContain('vráceno');
    });

    it('409 NOT_SAME_DAY: stav zůstane vyzvednutý a ukáže se proč', async () => {
      const picked = order({ status: 'PICKED_UP', pickedUpAt: '2026-12-10T08:30:00Z' });
      const { card, click, text } = await render({
        lists: [list([picked])],
        undoPickedUp: () => throwError(() => conflict({ from: 'PICKED_UP', to: 'NEW', reason: 'NOT_SAME_DAY' })),
      });

      await click(card('K7P2')!.querySelector('[data-testid="undo-button"]'));

      expect(card('K7P2')!.getAttribute('data-status')).toBe('PICKED_UP');
      expect(text('[data-testid="pickup-search-alert"]')).toContain(
        'K7P2 (Jana Nováková): Vrátit jde jen v den vyzvednutí',
      );
    });
  });

  describe('chyba 409 při vyzvednutí', () => {
    it('vrátí stav, ukáže hlášku u objednávky a načte aktuální seznam', async () => {
      const cancelled = list([petr, eva]);
      const { card, click, text, getPickupList } = await render({
        lists: [list(), cancelled],
        markPickedUp: () => throwError(() => conflict({ from: 'CANCELLED', to: 'PICKED_UP' })),
      });

      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));

      expect(getPickupList).toHaveBeenCalledTimes(2);
      // Zrušená objednávka po obnovení zmizí; proč, říká hláška nahoře (ne u karty, která zmizela).
      expect(card('K7P2')).toBeNull();
      expect(text('[data-testid="summary-picked"]')).toBe('0');
      expect(text('[data-testid="pickup-search-alert"]')).toBe(
        'K7P2 (Jana Nováková): Vyzvednout nejde: objednávka je zrušená. Seznam je obnovený.',
      );
    });

    it('404: objednávka zmizela, hláška nahoře', async () => {
      const { card, click, text } = await render({
        lists: [list(), list([petr, eva])],
        markPickedUp: () => throwError(() => new HttpErrorResponse({ status: 404 })),
      });

      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));

      expect(card('K7P2')).toBeNull();
      expect(text('[data-testid="pickup-search-alert"]')).toContain('Objednávka už neexistuje');
    });

    it('hláška u karty řekne, proč vyzvednout nejde', async () => {
      const { card, click, text } = await render({
        markPickedUp: () => throwError(() => conflict({ from: 'NO_SHOW', to: 'PICKED_UP' })),
      });

      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));

      expect(card('K7P2')!.getAttribute('data-status')).toBe('NEW');
      expect(text('[data-testid="pickup-search-alert"]')).toContain(
        'Vyzvednout nejde: objednávka je vedená jako nevyzvednutá',
      );
    });

    it('errorText pro ostatní chyby', () => {
      expect(errorText(new HttpErrorResponse({ status: 0 }), 'pickup')).toContain('Bez spojení');
      expect(errorText(new HttpErrorResponse({ status: 500 }), 'undo')).toContain('zkuste to znovu');
      expect(errorText(new Error('x'), 'pickup')).toContain('zkuste to znovu');
    });
  });

  describe('Enter ve vyhledávání', () => {
    it('při jediné shodě vydá objednávku a vyčistí pole pro dalšího zákazníka', async () => {
      const { type, enter, search, markPickedUp, card, codes } = await render();
      await type('k7p2');
      await enter();

      expect(markPickedUp).toHaveBeenCalledWith({ id: 'o-jana' });
      expect(search.value).toBe('');
      expect(codes()).toHaveLength(3);
      expect(card('K7P2')!.getAttribute('data-status')).toBe('PICKED_UP');
    });

    it('při více shodách nic neoznačí a poradí dopsat celý kód', async () => {
      const { type, enter, markPickedUp, text } = await render();
      await type('a');
      await enter();

      expect(markPickedUp).not.toHaveBeenCalled();
      expect(text('[data-testid="pickup-search-alert"]')).toContain('jen podle celého kódu');
    });

    it('jediná shoda podle jména nebo začátku kódu nestačí (vydal by se náhodný zákazník)', async () => {
      const { type, enter, markPickedUp, codes } = await render();
      await type('stastny');
      expect(codes()).toEqual(['M3XA']);
      await enter();
      await type('M3X');
      await enter();

      expect(markPickedUp).not.toHaveBeenCalled();
    });

    it('hláška zmizí, jakmile prodavačka změní dotaz', async () => {
      const { type, enter, text } = await render();
      await type('a');
      await enter();
      expect(text('[data-testid="pickup-search-alert"]')).not.toBe('');
      await type('ab');
      expect(text('[data-testid="pickup-search-alert"]')).toBe('');
    });

    it('při pomalé odpovědi nesmaže další rozepsaný kód', async () => {
      const response = new Subject<PickupOrderDto>();
      const { type, enter, search, fixture, markPickedUp } = await render({ markPickedUp: () => response });
      await type('K7P2');
      await enter();
      await type('M3');

      response.next(order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T09:05:00Z' }));
      response.complete();
      await fixture.whenStable();

      expect(search.value).toBe('M3');
      // Další Enter s neúplným kódem nic nevydá.
      await enter();
      expect(markPickedUp).toHaveBeenCalledTimes(1);
    });

    it('jiný den než dnes: Enter nevydává', async () => {
      const { type, enter, markPickedUp, text } = await render({ now: '2026-12-10T09:00:00Z' });
      expect(text('[data-testid="pickup-search-hint"]')).toContain('Enter nic nevydává');
      await type('K7P2');
      await enter();

      expect(markPickedUp).not.toHaveBeenCalled();
      expect(text('[data-testid="pickup-search-alert"]')).toContain('jen dnešní');
    });

    it('už vyzvednutou znovu neoznačí', async () => {
      const { type, enter, markPickedUp, text } = await render({
        lists: [list([order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T08:00:00Z' })])],
      });
      await type('K7P2');
      await enter();

      expect(markPickedUp).not.toHaveBeenCalled();
      expect(text('[data-testid="pickup-search-alert"]')).toContain('už je ve stavu „Vyzvednuto“');
    });

    it('při chybě pole nevyčistí, aby prodavačka viděla, u čeho to selhalo', async () => {
      const { type, enter, search, card } = await render({
        markPickedUp: () => throwError(() => new HttpErrorResponse({ status: 500 })),
      });
      await type('K7P2');
      await enter();

      expect(search.value).toBe('K7P2');
      expect(card('K7P2')!.getAttribute('data-status')).toBe('NEW');
      expect(card('K7P2')!.querySelector('[role="alert"]')?.textContent).toContain('zkuste to znovu');
    });
  });

  it('401 při vyzvednutí neukazuje chybu (přesměrování řeší interceptor)', async () => {
    const { card, click } = await render({
      markPickedUp: () => throwError(() => new HttpErrorResponse({ status: 401 })),
    });
    await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));
    expect(card('K7P2')!.querySelector('[role="alert"]')?.textContent?.trim()).toBe('');
  });

  it('jiný den než dnes: bez zvýraznění okna a s odkazem zpět na dnešek', async () => {
    const { el, text } = await render({ now: '2026-12-10T09:00:00Z' });
    expect(text('h1')).not.toContain('dnes');
    expect([...el.querySelectorAll('section[data-slot]')].map((s) => s.getAttribute('data-timing'))).toEqual([
      'other',
      'other',
      'other',
    ]);
    expect(el.textContent).toContain('Zpět na dnešek');
  });

  describe('focus po Vyzvednuto / Vrátit', () => {
    it('z klávesnice jde focus do hledání (další zákazník)', async () => {
      const { card, click, search } = await render();
      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'), true);
      expect(document.activeElement).toBe(search);
    });

    it('po klepnutí prstem jde focus na kartu (bez vysunutí klávesnice na tabletu)', async () => {
      const { card, click } = await render();
      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));
      expect(document.activeElement).toBe(card('K7P2'));
    });
  });

  describe('pravidelné obnovení', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    const refresh = REFRESH_EVERY_TICKS * TICK_MS;

    it('každou minutu načte seznam znovu', async () => {
      const { getPickupList, fixture } = await render();
      vi.advanceTimersByTime(refresh);
      await fixture.whenStable();
      expect(getPickupList).toHaveBeenCalledTimes(2);
    });

    it('neobnovuje, dokud se čeká na uložení', async () => {
      const response = new Subject<PickupOrderDto>();
      const { getPickupList, fixture, card, click } = await render({ markPickedUp: () => response });
      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));
      vi.advanceTimersByTime(refresh);
      await fixture.whenStable();
      expect(getPickupList).toHaveBeenCalledTimes(1);
    });

    it('po zavření stránky přestane', async () => {
      const { getPickupList, fixture } = await render();
      fixture.destroy();
      vi.advanceTimersByTime(refresh * 3);
      expect(getPickupList).toHaveBeenCalledTimes(1);
    });

    it('selhané obnovení nechá poslední seznam a ukáže hlášku; další pokus ji zase schová', async () => {
      const responses: (() => Observable<PickupListDto>)[] = [
        () => of(list()),
        () => throwError(() => new HttpErrorResponse({ status: 503 })),
        () => of(list([petr, order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T09:01:00Z' }), eva])),
      ];
      let call = 0;
      const { fixture, codes, text } = await render({ getPickupList: () => responses[call++]!() });

      vi.advanceTimersByTime(refresh);
      await fixture.whenStable();
      expect(codes()).toHaveLength(3);
      expect(text('[data-testid="summary-remaining"]')).toBe('3');
      expect(text('[data-testid="pickup-refresh-failed"]')).toContain('Seznam se nepodařilo obnovit');

      vi.advanceTimersByTime(refresh);
      await fixture.whenStable();
      expect(text('[data-testid="pickup-refresh-failed"]')).toBe('');
      expect(text('[data-testid="summary-picked"]')).toBe('1');
    });
  });

  it('první načtení selže: chyba s možností zkusit znovu', async () => {
    let call = 0;
    const { el, fixture, codes } = await render({
      getPickupList: () => (call++ === 0 ? throwError(() => new HttpErrorResponse({ status: 500 })) : of(list())),
    });
    expect(el.textContent).toContain('Objednávky se nepodařilo načíst');
    const retry = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Zkusit znovu'))!;
    retry.click();
    await fixture.whenStable();
    expect(codes()).toHaveLength(3);
  });

  describe('souběh načtení seznamu se zápisem', () => {
    /** Odpovědi na načtení seznamu postupně; každá je funkce, aby mohla vracet Subject. */
    function queue(...responses: (() => Observable<PickupListDto>)[]) {
      let call = 0;
      return () => responses[Math.min(call++, responses.length - 1)]!();
    }
    const picked = () => list([petr, order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T09:00:00Z' }), eva]);

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('rozběhnuté obnovení z časovače nepřepíše právě vydanou objednávku', async () => {
      const stale = new Subject<PickupListDto>();
      const { fixture, card, click, getPickupList, enter, type, markPickedUp } = await render({
        getPickupList: queue(
          () => of(list()),
          () => stale,
          () => of(picked()),
        ),
      });
      vi.advanceTimersByTime(REFRESH_EVERY_TICKS * TICK_MS); // GET visí
      await fixture.whenStable();

      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]')); // POST odpoví hned
      stale.next(list()); // starý seznam s K7P2 „Čeká“
      stale.complete();
      await fixture.whenStable();

      expect(card('K7P2')!.getAttribute('data-status')).toBe('PICKED_UP');
      // Odložené načtení po zápisu proběhlo a potvrdilo stav ze serveru.
      expect(getPickupList).toHaveBeenCalledTimes(3);
      // Ochrana „už je vyzvednutá“ dál funguje.
      await type('K7P2');
      await enter();
      expect(markPickedUp).toHaveBeenCalledTimes(1);
    });

    it('ruční Obnovit během čekání na uložení nevrátí stav; po uložení se načte znovu', async () => {
      const response = new Subject<PickupOrderDto>();
      const { fixture, el, card, click, getPickupList } = await render({
        getPickupList: queue(
          () => of(list()),
          () => of(list()), // odpověď z doby před uložením
          () => of(picked()),
        ),
        markPickedUp: () => response,
      });
      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));
      const refresh = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Obnovit seznam'))!;
      await click(refresh);

      expect(getPickupList).toHaveBeenCalledTimes(2);
      expect(card('K7P2')!.getAttribute('data-status')).toBe('PICKED_UP');

      response.next(order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T09:00:00Z' }));
      response.complete();
      await fixture.whenStable();

      expect(getPickupList).toHaveBeenCalledTimes(3);
      expect(card('K7P2')!.getAttribute('data-status')).toBe('PICKED_UP');
    });

    it('načtení po 409 jedné objednávky počká, až doběhne uložení jiné', async () => {
      const slow = new Subject<PickupOrderDto>();
      const { fixture, card, click, getPickupList } = await render({
        getPickupList: queue(
          () => of(list()),
          () => of(list([petr, order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T09:00:00Z' })])),
        ),
        markPickedUp: (p) =>
          p.id === 'o-jana' ? slow : throwError(() => conflict({ from: 'CANCELLED', to: 'PICKED_UP' })),
      });
      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]')); // čeká
      await click(card('R4TW')!.querySelector('[data-testid="pickup-button"]')); // 409

      expect(getPickupList).toHaveBeenCalledTimes(1);
      expect(card('K7P2')!.getAttribute('data-status')).toBe('PICKED_UP');

      slow.next(order({ status: 'PICKED_UP', pickedUpAt: '2026-12-11T09:00:00Z' }));
      slow.complete();
      await fixture.whenStable();

      expect(getPickupList).toHaveBeenCalledTimes(2);
      expect(card('R4TW')).toBeNull();
      expect(card('K7P2')!.getAttribute('data-status')).toBe('PICKED_UP');
    });

    it('úspěšné pravidelné obnovení smaže starou hlášku z předchozí akce', async () => {
      const { fixture, card, click, text } = await render({
        lists: [list(), list([petr, eva])],
        markPickedUp: () => throwError(() => conflict({ from: 'CANCELLED', to: 'PICKED_UP' })),
      });
      await click(card('K7P2')!.querySelector('[data-testid="pickup-button"]'));
      expect(text('[data-testid="pickup-search-alert"]')).toContain('je zrušená');

      vi.advanceTimersByTime(REFRESH_EVERY_TICKS * TICK_MS);
      await fixture.whenStable();
      expect(text('[data-testid="pickup-search-alert"]')).toBe('');
    });
  });

  it('dotaz jen s předvolbou ukáže nápovědu (filtr jako API)', async () => {
    const { type, text, codes } = await render();
    await type('+420');
    expect(text('[data-testid="pickup-prefix-hint"]')).toContain('Předvolbu +420 má každé číslo');
    // Stejně jako API: „420“ je část telefonu, vyhoví všem číslům s předvolbou.
    expect(codes()).toContain('K7P2');
    await type('+420 777');
    expect(text('[data-testid="pickup-prefix-hint"]')).toBe('');
  });
});
