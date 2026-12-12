import { describe, expect, it } from 'vitest';
import { foldText, matchesPickupQuery, parsePickupQuery, type SearchableOrder } from './pickup-search.js';

const jana: SearchableOrder = { code: 'K7P2', customerName: 'Jana Nováková', phone: '+420777123456' };
const petr: SearchableOrder = { code: 'X3MZ', customerName: 'Petr Šťastný', phone: '+420602987654' };

const find = (q: string) => [jana, petr].filter((o) => matchesPickupQuery(o, parsePickupQuery(q)!)).map((o) => o.code);

describe('hledání objednávky u výdeje', () => {
  it('prázdný dotaz (nebo jen mezery) = bez filtru', () => {
    expect(parsePickupQuery(undefined)).toBeNull();
    expect(parsePickupQuery('   ')).toBeNull();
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

  it('kód s číslicemi nehledá v telefonu („72“ by jinak našlo náhodná čísla)', () => {
    expect(parsePickupQuery('k7p2')!.phoneDigits).toBeNull();
  });

  it('část jména bez diakritiky a velikosti písmen', () => {
    expect(find('novak')).toEqual(['K7P2']);
    expect(find('NOVÁK')).toEqual(['K7P2']);
    expect(find('stastn')).toEqual(['X3MZ']);
    expect(find('jana nov')).toEqual(['K7P2']);
  });

  it.each(['777 123', '777123456', '+420 777 123 456', '420777123456', '00420 777-123-456', '(777) 123'])(
    'telefon „%s“ najde Janu',
    (q) => {
      expect(find(q)).toEqual(['K7P2']);
    },
  );

  it('telefon: méně než 3 číslice nehledá (našlo by skoro každé číslo)', () => {
    expect(parsePickupQuery('77')!.phoneDigits).toBeNull();
    expect(find('77')).toEqual([]);
  });

  it('nic neodpovídá → prázdný výsledek', () => {
    expect(find('svoboda')).toEqual([]);
    expect(find('111 222')).toEqual([]);
  });
});
