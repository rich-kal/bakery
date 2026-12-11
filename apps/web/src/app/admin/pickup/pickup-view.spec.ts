import {
  filterOrders,
  fold,
  formatPhone,
  formatPrice,
  groupBySlot,
  matchesQuery,
  pragueNow,
  slotLabel,
  summarize,
} from './pickup-view';

const jana = { code: 'K7P2', customerName: 'Jana Nováková', phone: '+420 777 123 456' };
const petr = { code: 'M3XA', customerName: 'Petr Šťastný', phone: '602987654' };

describe('fold', () => {
  it('odstraní diakritiku a velká písmena', () => {
    expect(fold('  Šťastný Nováková ')).toBe('stastny novakova');
  });
});

describe('matchesQuery', () => {
  it('prázdný dotaz vyhoví všem', () => {
    expect(matchesQuery(jana, '  ')).toBe(true);
  });

  it('kód bez ohledu na velikost písmen, celý i začátek', () => {
    expect(matchesQuery(jana, 'k7p2')).toBe(true);
    expect(matchesQuery(jana, 'K7')).toBe(true);
    expect(matchesQuery(petr, 'k7p2')).toBe(false);
  });

  it('jméno bez diakritiky i s ní, část jména', () => {
    expect(matchesQuery(jana, 'novakova')).toBe(true);
    expect(matchesQuery(jana, 'Nováková')).toBe(true);
    expect(matchesQuery(petr, 'stast')).toBe(true);
    expect(matchesQuery(petr, 'jana')).toBe(false);
  });

  it('část telefonu s mezerou i bez, s +420 i bez', () => {
    expect(matchesQuery(jana, '777 12')).toBe(true);
    expect(matchesQuery(jana, '77712')).toBe(true);
    expect(matchesQuery(jana, '+420 777 123 456')).toBe(true);
    expect(matchesQuery(jana, '777123456')).toBe(true);
    expect(matchesQuery(petr, '602 987')).toBe(true);
    expect(matchesQuery(petr, '777 12')).toBe(false);
  });

  it('telefon chce aspoň 3 číslice (2 číslice by našly skoro každého)', () => {
    expect(matchesQuery(jana, '77')).toBe(false);
  });
});

describe('filterOrders', () => {
  it('vrátí jen shody v původním pořadí', () => {
    expect(filterOrders([jana, petr], 'petr')).toEqual([petr]);
    expect(filterOrders([jana, petr], '')).toEqual([jana, petr]);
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

  it('telefon s mezerami', () => {
    expect(formatPhone('602987654')).toBe('602 987 654');
    expect(formatPhone('+420 777 123 456')).toBe('+420 777 123 456');
  });
});
