import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { describe, expect, it } from 'vitest';
import { AuthError } from '../auth/auth-error.js';
import { DomainError } from '../domain/index.js';
import { Prisma } from '../generated/prisma/client.js';
import { ORDER_ERROR_CODES, ORDER_ERROR_STATUS, OrderError } from './order-error.js';
import { toOrderErrorBody } from './order-error.filter.js';

const prismaError = (code: string) =>
  new Prisma.PrismaClientKnownRequestError('DB detail s osobními údaji', { code, clientVersion: 'test' });

describe('převod chyb objednávky na OrderErrorDto', () => {
  it('OrderError: kód, status a detaily beze změny', () => {
    const { body, unexpected } = toOrderErrorBody(
      new OrderError('CAPACITY_EXCEEDED', 'Rohlík: zbývá jen 2 ks.', { remaining: 2 }),
    );
    expect(body).toEqual({
      statusCode: 409,
      code: 'CAPACITY_EXCEEDED',
      message: 'Rohlík: zbývá jen 2 ks.',
      details: { remaining: 2 },
    });
    expect(unexpected).toBe(false);
  });

  it('chyba ValidationPipe → 400 VALIDATION_ERROR se seznamem zpráv', () => {
    const { body } = toOrderErrorBody(new BadRequestException(['items.0.quantity must not be less than 1']));
    expect(body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      details: { messages: ['items.0.quantity must not be less than 1'] },
    });
    expect(toOrderErrorBody(new BadRequestException('Unexpected token')).body.details).toEqual({
      messages: ['Unexpected token'],
    });
  });

  it('neplatný argument z domény → 400 VALIDATION_ERROR', () => {
    expect(toOrderErrorBody(new DomainError('INVALID_ARGUMENT', 'x')).body).toMatchObject({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
    });
  });

  it('AuthError z guardu projde beze změny (401 UNAUTHENTICATED, 403 FORBIDDEN)', () => {
    expect(toOrderErrorBody(new AuthError('UNAUTHENTICATED'))).toEqual({
      body: { statusCode: 401, code: 'UNAUTHENTICATED', message: 'Přihlaste se prosím.' },
      unexpected: false,
    });
    expect(toOrderErrorBody(new AuthError('FORBIDDEN')).body).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });

  it('throttler → 429 TOO_MANY_REQUESTS', () => {
    expect(toOrderErrorBody(new ThrottlerException()).body).toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
    });
  });

  it('jiná 4xx zachová status', () => {
    expect(toOrderErrorBody(new HttpException('Too large', HttpStatus.PAYLOAD_TOO_LARGE)).body.statusCode).toBe(413);
  });

  it.each(['P2024', 'P2028', 'P1001', 'P1017'])(
    'Prisma %s (timeout, pool, spojení) → 503 TEMPORARILY_UNAVAILABLE',
    (code) => {
      const { body, unexpected } = toOrderErrorBody(prismaError(code));
      expect(body).toMatchObject({ statusCode: 503, code: 'TEMPORARILY_UNAVAILABLE' });
      expect(body.message).not.toContain('osobními');
      expect(unexpected).toBe(true);
    },
  );

  it('jiná chyba → 500 INTERNAL_ERROR bez zprávy z DB', () => {
    const { body, unexpected } = toOrderErrorBody(prismaError('P2002'));
    expect(body).toMatchObject({ statusCode: 500, code: 'INTERNAL_ERROR' });
    expect(body.message).not.toContain('osobními');
    expect(unexpected).toBe(true);
    expect(toOrderErrorBody(new Error('boom')).body.code).toBe('INTERNAL_ERROR');
  });

  it('každý kód má HTTP status', () => {
    for (const code of ORDER_ERROR_CODES) expect(ORDER_ERROR_STATUS[code]).toBeGreaterThanOrEqual(400);
  });
});
