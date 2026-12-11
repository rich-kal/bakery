import { HttpErrorResponse } from '@angular/common/http';
import type { OrderErrorCode, OrderErrorDto } from '@pekarna/api-client';
import { describeOrderError } from './order-errors';

function httpError(code: OrderErrorCode, details?: OrderErrorDto['details'], status = 400): HttpErrorResponse {
  return new HttpErrorResponse({ status, error: { statusCode: status, code, message: 'English message', details } });
}

describe('chyby objednávky → česká hláška', () => {
  it('kapacita: název výrobku a zbývající kusy, obnovit katalog', () => {
    const f = describeOrderError(
      httpError('CAPACITY_EXCEEDED', { productId: 'r', productName: 'Rohlík', remaining: 2, requested: 5 }, 409),
      '541 000 123',
    );
    expect(f.message).toContain('Rohlík: zbývá už jen 2 ks.');
    expect(f.followUp).toBe('reloadCatalog');
  });

  it('kapacita s nulou = vyprodáno; bez detailů obecná hláška', () => {
    expect(
      describeOrderError(httpError('CAPACITY_EXCEEDED', { productName: 'Vánočka', remaining: 0 }, 409), null).message,
    ).toContain('Vánočka: už je vyprodáno.');
    expect(describeOrderError(httpError('CAPACITY_EXCEEDED', undefined, 409), null).message).toContain(
      'nezbývá dost kusů',
    );
  });

  it('den po uzávěrce: vybrat jiný den, obnovit dny', () => {
    const f = describeOrderError(httpError('DAY_NOT_ORDERABLE', { reason: 'AFTER_CUTOFF' }, 409), null);
    expect(f.message).toContain('Vyberte prosím jiný den');
    expect(f.followUp).toBe('reloadDays');
  });

  it('špatný telefon patří k poli telefon', () => {
    expect(describeOrderError(httpError('INVALID_PHONE'), null).field).toBe('phone');
  });

  it.each<[OrderErrorCode, string]>([
    ['VALIDATION_ERROR', 'Zkontrolujte prosím údaje'],
    ['TOO_MANY_REQUESTS', 'za minutu'],
    ['TEMPORARILY_UNAVAILABLE', 'přetížený'],
  ])('%s → česky, bez anglické zprávy z API', (code, expected) => {
    const f = describeOrderError(httpError(code), '541 000 123');
    expect(f.message).toContain(expected);
    expect(f.message).not.toContain('English');
  });

  it('výpadek sítě nebo neznámá odpověď → obecná hláška s telefonem', () => {
    const f = describeOrderError(
      new HttpErrorResponse({ status: 0, error: new ProgressEvent('error') }),
      '541 000 123',
    );
    expect(f.message).toContain('nepodařilo odeslat');
    expect(f.message).toContain('541 000 123');
    expect(describeOrderError(new Error('boom'), null).message).not.toContain('boom');
  });
});
