import {
  formatCzk,
  formatDayLong,
  formatDayMonth,
  formatPhone,
  formatTime,
  formatWeekday,
  previousDay,
} from './format';

const NBSP = ' ';

describe('formátování (Kč z haléřů, kalendářní dny)', () => {
  it('haléře zobrazí v Kč, desetiny jen když nejsou nulové', () => {
    expect(formatCzk(5900)).toBe(`59${NBSP}Kč`);
    expect(formatCzk(450)).toBe(`4,50${NBSP}Kč`);
    expect(formatCzk(0)).toBe(`0${NBSP}Kč`);
    expect(formatCzk(106800).replace(/\s/g, ' ')).toBe('1 068 Kč');
  });

  it('den v týdnu a datum nezávisí na časové zóně zařízení', () => {
    expect(formatWeekday('2026-12-14')).toBe('Pondělí');
    expect(formatDayMonth('2026-12-14')).toBe('14. 12.');
    expect(formatDayLong('2026-12-13')).toBe('neděle 13. 12.');
  });

  it('předchozí den přes hranici měsíce a roku (uzávěrka D-1)', () => {
    expect(previousDay('2026-12-14')).toBe('2026-12-13');
    expect(previousDay('2027-01-01')).toBe('2026-12-31');
    expect(previousDay('2028-03-01')).toBe('2028-02-29');
  });

  it('čas bez úvodní nuly, telefon po trojicích', () => {
    expect(formatTime('06:30')).toBe('6:30');
    expect(formatTime('14:00')).toBe('14:00');
    expect(formatPhone('+420541000123')).toBe('541 000 123');
    expect(formatPhone('12345')).toBe('12345');
  });
});
