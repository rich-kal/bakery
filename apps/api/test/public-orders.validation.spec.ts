import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { OrderingSettings } from '../src/orders/ordering-settings.js';
import { orderBody as body, postOrder } from './public-orders.helpers.js';
import { createTestApp } from './test-app.js';

// Jen jedna aplikace na soubor: nestjs-pino drží logger globálně, druhá aplikace v témž procesu by logovala do první.
describe('POST /api/public/orders bez DB: validace, throttler, trust proxy', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // Prisma se v těchto testech nesmí zavolat: všechno spadne už na validaci.
    const forbidden = () => {
      throw new Error('DB se nemá volat');
    };
    ({ app } = await createTestApp({
      override: (b) => b.overrideProvider(OrderingSettings).useValue({ forDay: vi.fn(forbidden) }),
    }));
  });

  afterAll(async () => {
    await app.close();
  });

  const post = (payload: unknown, ip?: string) => postOrder(app.getHttpServer(), payload, ip);

  /** Chyba DTO má stejný tvar jako ostatní chyby objednávky (OrderErrorDto). */
  async function expectValidationError(payload: unknown, messagePart?: string) {
    const res = await post(payload).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, code: 'VALIDATION_ERROR', message: expect.any(String) });
    expect(res.body.details.messages).toEqual(expect.arrayContaining([expect.any(String)]));
    if (messagePart) expect(res.body.details.messages.join('\n')).toContain(messagePart);
    return res;
  }

  it('bez souhlasu se zpracováním údajů → 400 VALIDATION_ERROR', async () => {
    await expectValidationError(body({ consent: false }), 'souhlasu');
    const { consent: _c, ...withoutConsent } = body();
    await expectValidationError(withoutConsent, 'souhlasu');
  });

  it('neznámé pole → 400 VALIDATION_ERROR (forbidNonWhitelisted)', async () => {
    await expectValidationError(body({ status: 'PICKED_UP' }), 'status');
  });

  it.each([
    ['0 kusů', { items: [{ productId: 'a', quantity: 0 }] }],
    ['51 kusů', { items: [{ productId: 'a', quantity: 51 }] }],
    ['bez položek', { items: [] }],
    ['špatné datum', { pickupDate: '5. 3. 2031' }],
    ['prázdné jméno', { customerName: '   ' }],
    ['špatný e-mail', { email: 'jana@' }],
  ])('%s → 400 VALIDATION_ERROR', async (_name, overrides) => {
    await expectValidationError(body(overrides));
  });

  it('nečitelný JSON → 400 (tvar Nestu: body parser běží před routou, filtr endpointu ho nevidí)', async () => {
    const res = await post('{"items": [').set('Content-Type', 'application/json');
    expect(res.status).toBe(400);
  });

  it('neplatný telefon → 400 INVALID_PHONE', async () => {
    const res = await post(body({ phone: '12345' })).expect(400);
    expect(res.body).toMatchObject({ statusCode: 400, code: 'INVALID_PHONE' });
  });

  it('stejný výrobek dvakrát → 400 DUPLICATE_PRODUCT', async () => {
    const items = [
      { productId: 'a', quantity: 1 },
      { productId: 'a', quantity: 2 },
    ];
    const res = await post(body({ items })).expect(400);
    expect(res.body).toMatchObject({ code: 'DUPLICATE_PRODUCT', details: { productId: 'a' } });
  });

  it('6. požadavek za minutu ze stejné IP → 429, jiná IP projde', async () => {
    const ip = '203.0.113.7';
    for (let i = 0; i < 5; i++) await post({}, ip).expect(400);
    const res = await post({}, ip).expect(429);
    expect(res.body).toMatchObject({ statusCode: 429, code: 'TOO_MANY_REQUESTS' });
    await post({}, '203.0.113.8').expect(400);
  });

  it('podvržené X-Forwarded-For limit neobejde: počítá se adresa, kterou připsala lokální proxy', async () => {
    const real = '203.0.113.20';
    for (let i = 0; i < 5; i++) await post({}, `10.0.0.${i}, ${real}`).expect(400);
    await post({}, `1.2.3.4, ${real}`).expect(429);
  });
});
