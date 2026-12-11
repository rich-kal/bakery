import { describe, expect, it } from 'vitest';
import { parseCalendarDate } from '../domain/index.js';
import { capacityLockKey, sortLockKeys } from './capacity-lock.js';

describe('zámky kapacity', () => {
  it('klíč zámku obsahuje den i výrobek', () => {
    expect(capacityLockKey(parseCalendarDate('2026-12-12'), 'abc')).toBe('capacity:2026-12-12:abc');
  });

  it('klíče řadí číselně jako bigint (i záporné a větší než 2^53), bez duplicit', () => {
    expect(sortLockKeys(['10', '-5', '9', '9223372036854775807', '-9223372036854775808', '10'])).toEqual([
      '-9223372036854775808',
      '-5',
      '9',
      '10',
      '9223372036854775807',
    ]);
    expect(sortLockKeys(['9007199254740993', '9007199254740992'])).toEqual(['9007199254740992', '9007199254740993']);
  });
});
