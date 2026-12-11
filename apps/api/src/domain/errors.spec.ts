import { describe, expect, it } from 'vitest';
import { DomainError, isDomainError } from './errors.js';

describe('DomainError', () => {
  it('nese kód, zprávu a detaily a je to Error', () => {
    const error = new DomainError('CAPACITY_EXCEEDED', 'Zbývá jen 2 ks.', { remaining: 2 });
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('DomainError');
    expect(error.code).toBe('CAPACITY_EXCEEDED');
    expect(error.message).toBe('Zbývá jen 2 ks.');
    expect(error.details).toEqual({ remaining: 2 });
  });

  it('isDomainError rozliší doménovou chybu od ostatních', () => {
    expect(isDomainError(new DomainError('INVALID_ARGUMENT', 'x'))).toBe(true);
    expect(isDomainError(new Error('x'))).toBe(false);
    expect(isDomainError('x')).toBe(false);
  });
});
