import { describe, expect, it } from 'vitest';
import { authCookieOptions, clearAuthCookieOptions } from './auth-cookie.js';

describe('přihlašovací cookie', () => {
  it('httpOnly, SameSite=Strict, Path=/api, 12 h; Secure podle prostředí', () => {
    expect(authCookieOptions(true)).toEqual({
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/api',
      maxAge: 12 * 60 * 60 * 1000,
    });
    expect(authCookieOptions(false).secure).toBe(false);
  });

  it('smazání používá stejné atributy bez maxAge', () => {
    expect(clearAuthCookieOptions(true)).toEqual({ httpOnly: true, secure: true, sameSite: 'strict', path: '/api' });
  });
});
