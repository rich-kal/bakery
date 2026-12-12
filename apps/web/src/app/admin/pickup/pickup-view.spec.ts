import {
  filterOrders,
  findByFullCode,
  isCountryPrefixOnly,
  foldText,
  formatPrice,
  groupBySlot,
  matchesPickupQuery,
  parsePickupQuery,
  pragueNow,
  slotLabel,
  summarize,
} from './pickup-view';

// Stejné případy jako apps/api/src/pickup/pickup-search.spec.ts (web musí najít totéž co API).
// Telefon je ve tvaru, jak ho posílá API výdeje (formátovaný pro zobrazení).
const jana = { code: 'K7P2', customerName: 'Jana Nováková', phone: '+420 777 123 456' };
const petr = { code: 'X3MZ', customerName: 'Petr Šťastný', phone: '+420 602 987 654' };

const find = (q: string) => [jana, petr].filter((o) => matchesPickupQuery(o, parsePickupQuery(q)!)).map((o) => o.code);

describe('hledání objednávky u výdeje (shodné s API)', () => {
  it('prázdný dotaz (nebo jen mezery) = bez filtru', () => {
    expect(parsePickupQuery(undefined)).toBeNull();
    expect(parsePickupQuery('   ')).toBeNull();
    expect(filterOrders([jana, petr], '  ')).toEqual([jana, petr]);
  });

  it('foldText: bez diakritiky, malými, jedna mezera', () => {
    expect(foldText('  Petr   ŠŤASTNÝ ')).toBe('petr stastny');
    expect(foldText('Řehoř Žluťoučký')).toBe('rehor zlutoucky');
  });

  it('kód bez ohledu na velikost písmen, celý i začátek', () => {
    expect(find('k7p2')).toEqual(['K7P2']);
    expect(find('K7P2')).toEqual(['K7P2']);
    expect(find('x3')).toEqual(['X3MZ']);
  });

  it('kód jen jako začátek, ne uprostřed („7P“ nenajde K7P2)', () => {
    expect(find('7p')).toEqual([]);
  });

  it('kód s číslicemi nehledá v telefonu („72“ by jinak našlo náhodná čísla)', () => {
    expect(parsePickupQuery('k7p2')!.phoneDigits).toBeNull();
  });

  it('část jména bez diakritiky a velikosti písmen, i s více mezerami', () => {
    expect(find('novak')).toEqual(['K7P2']);
    expect(find('NOVÁK')).toEqual(['K7P2']);
    expect(find('stastn')).toEqual(['X3MZ']);
    expect(find('jana nov')).toEqual(['K7P2']);
    expect(find('jana   nov')).toEqual(['K7P2']);
  });

  it.each([
    '777 123',
    '777123456',
    '+420 777 123 456',
    '420777123456',
    '00420 777-123-456',
    '(777) 123',
    '+420 77',
    '777.123',
    '777 12',
  ])('telefon „%s“ najde Janu', (q) => {
    expect(find(q)).toEqual(['K7P2']);
  });

  it('telefon: část čísla s předvolbou', () => {
    expect(find('+420 602 987')).toEqual(['X3MZ']);
  });

  it('telefon: méně než 3 číslice nehledá (našlo by skoro každé číslo)', () => {
    expect(parsePickupQuery('77')!.phoneDigits).toBeNull();
    expect(find('77')).toEqual([]);
  });

  it('nic neodpovídá → prázdný výsledek', () => {
    expect(find('svoboda')).toEqual([]);
    expect(find('111 222')).toEqual([]);
  });
});

describe('findByFullCode (rychlý výdej Enterem)', () => {
  it('najde jen celý kód bez ohledu na velikost písmen a okolní mezery', () => {
    expect(findByFullCode([jana, petr], ' k7p2 ')).toBe(jana);
  });

  it('začátek kódu, jméno ani telefon nestačí', () => {
    expect(findByFullCode([jana, petr], 'k7p')).toBeNull();
    expect(findByFullCode([jana, petr], 'jana')).toBeNull();
    expect(findByFullCode([jana, petr], '777 123')).toBeNull();
  });

  it('neexistující kód → null', () => {
    expect(findByFullCode([jana, petr], 'ZZZZ')).toBeNull();
  });
});

describe('slotLabel', () => {
  it('zkrátí úvodní nulu a použije pomlčku', () => {
    expect(slotLabel('06:30-09:00')).toBe('6:30–9:00');
    expect(slotLabel('14:00-17:00')).toBe('14:00–17:00');
    expect(slotLabel('ráno')).toBe('ráno');
  });
});

describe('pragueNow', () => {
  it('den a minuta v Europe/Prague v zimě (UTC+1)', () => {
    expect(pragueNow(new Date('2026-12-11T23:30:00Z'))).toEqual({ date: '2026-12-12', minute: 30 });
  });

  it('v létě (UTC+2)', () => {
    expect(pragueNow(new Date('2026-07-01T07:15:00Z'))).toEqual({ date: '2026-07-01', minute: 9 * 60 + 15 });
  });
});

describe('groupBySlot', () => {
  const orders = [
    { id: 'a', pickupSlot: '06:30-09:00' },
    { id: 'b', pickupSlot: '14:00-17:00' },
    { id: 'c', pickupSlot: '09:00-12:00' },
    { id: 'd', pickupSlot: '06:30-09:00' },
  ];

  it('bez času chronologicky, objednávky v okně v pořadí z API', () => {
    const groups = groupBySlot(orders, null);
    expect(groups.map((g) => g.slot)).toEqual(['06:30-09:00', '09:00-12:00', '14:00-17:00']);
    expect(groups[0]?.orders.map((o) => o.id)).toEqual(['a', 'd']);
    expect(groups.every((g) => g.timing === 'other')).toBe(true);
  });

  it('probíhající okno nahoře, pak další, dřívější na konci', () => {
    const groups = groupBySlot(orders, 10 * 60);
    expect(groups.map((g) => [g.slot, g.timing])).toEqual([
      ['09:00-12:00', 'current'],
      ['14:00-17:00', 'upcoming'],
      ['06:30-09:00', 'past'],
    ]);
  });

  it('hranice okna: začátek patří do okna, konec už ne', () => {
    expect(groupBySlot(orders, 9 * 60).find((g) => g.timing === 'current')?.slot).toBe('09:00-12:00');
  });

  it('mezi okny (polední pauza) žádné není aktuální, nejbližší další je první', () => {
    const groups = groupBySlot(orders, 13 * 60);
    expect(groups.some((g) => g.timing === 'current')).toBe(false);
    expect(groups[0]?.slot).toBe('14:00-17:00');
  });
});

describe('summarize', () => {
  it('spočítá vyzvednuto, zbývá a nevyzvednuto', () => {
    const s = summarize([{ status: 'NEW' }, { status: 'PICKED_UP' }, { status: 'NEW' }, { status: 'NO_SHOW' }]);
    expect(s).toEqual({ pickedUp: 1, remaining: 2, noShow: 1, total: 4 });
  });
});

describe('formátování', () => {
  it('cena z haléřů', () => {
    expect(formatPrice(2100).replace(/\s/g, ' ')).toBe('21 Kč');
    expect(formatPrice(2150).replace(/\s/g, ' ')).toBe('21,50 Kč');
  });
});

describe('isCountryPrefixOnly', () => {
  it.each(['420', '+420', '00420', ' + 420 '])('„%s“ je jen předvolba', (q) => {
    expect(isCountryPrefixOnly(q)).toBe(true);
  });

  it.each(['', '4200', '+420 7', '777', 'k7p2'])('„%s“ není jen předvolba', (q) => {
    expect(isCountryPrefixOnly(q)).toBe(false);
  });
});
