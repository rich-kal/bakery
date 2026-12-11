import { HttpErrorResponse } from '@angular/common/http';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService, type UserDto } from '@pekarna/api-client';
import { Observable, of, throwError } from 'rxjs';
import { AdminLayout } from '../admin-layout';
import { authGuard } from './auth.guard';
import { LoginPage, loginErrorMessage } from './login-page';
import { Session, safeReturnUrl } from './session';

const owner: UserDto = { id: 'u1', name: 'Majitel', email: 'majitel@pekarna.berich.cz', role: 'OWNER' };

@Component({ selector: 'app-dummy', template: '<h1>Plán</h1>' })
class Dummy {}

function setup(auth: Partial<Record<keyof AuthService, unknown>>) {
  TestBed.configureTestingModule({
    providers: [
      { provide: AuthService, useValue: auth },
      provideRouter(
        [
          { path: 'admin/prihlaseni', component: LoginPage },
          {
            path: 'admin',
            component: AdminLayout,
            canActivate: [authGuard],
            children: [
              { path: '', component: Dummy },
              { path: 'vyroba', component: Dummy },
            ],
          },
        ],
        withComponentInputBinding(),
      ),
    ],
  });
}

const unauthorized = () => throwError(() => new HttpErrorResponse({ status: 401 }));

describe('authGuard', () => {
  it('nepřihlášený → přihlášení s ?navrat= na původní stránku', async () => {
    setup({ getMe: vi.fn(unauthorized) });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/admin/vyroba?datum=2026-12-12');

    expect(TestBed.inject(Router).url).toBe('/admin/prihlaseni?navrat=%2Fadmin%2Fvyroba%3Fdatum%3D2026-12-12');
  });

  it('přihlášený → stránka, v hlavičce jméno a role; /api/me se volá jen jednou', async () => {
    const getMe = vi.fn(() => of(owner));
    setup({ getMe });
    const harness = await RouterTestingHarness.create();

    await harness.navigateByUrl('/admin/vyroba');
    await harness.navigateByUrl('/admin');

    expect(TestBed.inject(Router).url).toBe('/admin');
    const user = (harness.routeNativeElement as HTMLElement).querySelector('[data-testid="current-user"]');
    expect(user?.textContent?.replace(/\s+/g, ' ').trim()).toBe('Majitel (majitel)');
    expect(getMe).toHaveBeenCalledOnce();
  });

  it('odhlášení v hlavičce: zavolá API a vrátí na přihlášení; další vstup už guard nepustí', async () => {
    const getMe = vi.fn<() => Observable<UserDto>>(() => of(owner));
    const logout = vi.fn(() => of(undefined));
    setup({ getMe, logout });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin');

    getMe.mockImplementation(unauthorized);
    const button = [...(harness.routeNativeElement as HTMLElement).querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Odhlásit',
    )!;
    button.click();
    await harness.fixture.whenStable();

    expect(logout).toHaveBeenCalledOnce();
    expect(TestBed.inject(Router).url).toBe('/admin/prihlaseni');
    expect(TestBed.inject(Session).user()).toBeNull();
  });
});

describe('LoginPage', () => {
  async function renderLogin(login: () => Observable<UserDto>, url = '/admin/prihlaseni?navrat=%2Fadmin%2Fvyroba') {
    setup({ login: vi.fn(login), getMe: vi.fn(() => of(owner)) });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    const el = harness.routeNativeElement as HTMLElement;
    const fill = (selector: string, value: string) => {
      const input = el.querySelector<HTMLInputElement>(selector)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    const submit = async () => {
      el.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await harness.fixture.whenStable();
    };
    return { harness, el, fill, submit };
  }

  it('po přihlášení přesměruje na původní stránku', async () => {
    const { fill, submit } = await renderLogin(() => of(owner));

    fill('#login-email', 'majitel@pekarna.berich.cz');
    fill('#login-password', 'heslo');
    await submit();

    expect(TestBed.inject(Router).url).toBe('/admin/vyroba');
    expect(TestBed.inject(Session).user()).toEqual(owner);
  });

  it('špatné heslo → česká hláška bez detailu, heslo se smaže', async () => {
    const { el, fill, submit } = await renderLogin(() =>
      throwError(
        () =>
          new HttpErrorResponse({
            status: 401,
            error: { code: 'INVALID_CREDENTIALS', message: 'Invalid credentials' },
          }),
      ),
    );

    fill('#login-email', 'majitel@pekarna.berich.cz');
    fill('#login-password', 'spatne');
    await submit();

    expect(el.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Nesprávný e-mail nebo heslo.');
    expect(el.textContent).not.toMatch(/401|Invalid|Vyplňte/);
    expect(el.querySelector<HTMLInputElement>('#login-password')!.value).toBe('');
    expect(TestBed.inject(Router).url).toContain('/admin/prihlaseni');
  });

  it('prázdný formulář API nevolá a ukáže, co chybí', async () => {
    const login = vi.fn(() => of(owner));
    const { el, submit } = await renderLogin(login);

    await submit();

    expect(login).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Vyplňte e-mail.');
    expect(el.textContent).toContain('Vyplňte heslo.');
  });
});

describe('loginErrorMessage', () => {
  it('česky podle stavu, bez technických detailů', () => {
    expect(loginErrorMessage(new HttpErrorResponse({ status: 401 }))).toBe('Nesprávný e-mail nebo heslo.');
    expect(loginErrorMessage(new HttpErrorResponse({ status: 429 }))).toContain('Příliš mnoho pokusů');
    expect(loginErrorMessage(new HttpErrorResponse({ status: 0 }))).toContain('Zkontrolujte připojení');
    expect(loginErrorMessage(new Error('boom'))).toContain('Přihlášení se nepodařilo');
  });
});

describe('safeReturnUrl', () => {
  it('pustí jen interní cesty pod /admin', () => {
    expect(safeReturnUrl('/admin/vyroba?datum=2026-12-12')).toBe('/admin/vyroba?datum=2026-12-12');
    expect(safeReturnUrl('/admin')).toBe('/admin');
    expect(safeReturnUrl('https://zlo.example/admin')).toBe('/admin');
    expect(safeReturnUrl('//zlo.example')).toBe('/admin');
    expect(safeReturnUrl('/administrace-jinde')).toBe('/admin');
    expect(safeReturnUrl('/admin/prihlaseni')).toBe('/admin');
    expect(safeReturnUrl(undefined)).toBe('/admin');
  });
});
