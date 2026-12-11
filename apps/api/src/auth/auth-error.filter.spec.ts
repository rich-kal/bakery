import { BadRequestException, NotFoundException } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { describe, expect, it } from 'vitest';
import { Prisma } from '../generated/prisma/client.js';
import { AuthError } from './auth-error.js';
import { toAuthErrorBody } from './auth-error.filter.js';

describe('převod chyb přihlášení na AuthErrorDto', () => {
  it('AuthError beze změny', () => {
    expect(toAuthErrorBody(new AuthError('INVALID_CREDENTIALS'))).toEqual({
      body: { statusCode: 401, code: 'INVALID_CREDENTIALS', message: 'Nesprávný e-mail nebo heslo.' },
      unexpected: false,
    });
    expect(toAuthErrorBody(new AuthError('FORBIDDEN')).body.statusCode).toBe(403);
  });

  it('ValidationPipe → 400 VALIDATION_ERROR se seznamem zpráv', () => {
    expect(toAuthErrorBody(new BadRequestException(['password should not be empty'])).body).toEqual({
      statusCode: 400,
      code: 'VALIDATION_ERROR',
      message: 'Vyplňte e-mail a heslo.',
      details: { messages: ['password should not be empty'] },
    });
  });

  it('throttler → 429 TOO_MANY_REQUESTS', () => {
    expect(toAuthErrorBody(new ThrottlerException()).body).toMatchObject({
      statusCode: 429,
      code: 'TOO_MANY_REQUESTS',
    });
  });

  it('jiná 4xx zachová status', () => {
    expect(toAuthErrorBody(new NotFoundException()).body.statusCode).toBe(404);
  });

  it('nedostupná DB → 503, jiná chyba → 500; obojí neočekávané', () => {
    const transient = new Prisma.PrismaClientKnownRequestError('detail', { code: 'P2024', clientVersion: 'test' });
    expect(toAuthErrorBody(transient)).toMatchObject({
      body: { statusCode: 503, code: 'TEMPORARILY_UNAVAILABLE' },
      unexpected: true,
    });
    expect(toAuthErrorBody(new Error('boom'))).toMatchObject({
      body: { statusCode: 500, code: 'INTERNAL_ERROR' },
      unexpected: true,
    });
  });
});
