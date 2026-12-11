import { validateSync } from 'class-validator';
import { describe, expect, it } from 'vitest';
import { IsCalendarDate, isCalendarDate } from './calendar-date.js';

class Dto {
  @IsCalendarDate()
  date!: unknown;
}

function errorsFor(date: unknown) {
  const dto = new Dto();
  dto.date = date;
  return validateSync(dto);
}

describe('IsCalendarDate', () => {
  it.each(['2026-12-12', '2028-02-29'])('přijme %s', (value) => {
    expect(isCalendarDate(value)).toBe(true);
    expect(errorsFor(value)).toHaveLength(0);
  });

  it.each(['2026-02-30', '2027-02-29', '2026-13-01', '12.12.2026', '2026-12-12T00:00:00Z', '', 20261212, null])(
    'odmítne %s',
    (value) => {
      expect(isCalendarDate(value)).toBe(false);
      const errors = errorsFor(value);
      expect(errors).toHaveLength(1);
      expect(errors[0]?.constraints?.['isCalendarDate']).toContain('YYYY-MM-DD');
    },
  );
});
