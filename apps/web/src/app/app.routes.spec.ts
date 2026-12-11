import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService, type UserDto } from '@pekarna/api-client';
import { of, throwError } from 'rxjs';
import { routes } from './app.routes';
import { NotFound } from './not-found/not-found';

const staff: UserDto = { id: 'u2', name: 'Prodavačka', email: 'prodej@pekarna.berich.cz', role: 'STAFF' };

describe('routing', () => {
  let harness: RouterTestingHarness;
  let getMe: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    // Stav API v patičce volá HttpClient; v testech routingu bez skutečných požadavků.
    getMe = vi.fn(() => of(staff));
    TestBed.configureTestingModule({
      providers: [
        provideRouter(routes),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { getMe } },
      ],
    });
    harness = await RouterTestingHarness.create();
  });

  function heading(): string | undefined {
    return (harness.routeNativeElement as HTMLElement | null)?.querySelector('h1')?.textContent?.trim();
  }

  it('/ vykreslí zákaznickou úvodní stránku', async () => {
    await harness.navigateByUrl('/');

    expect(harness.fixture.nativeElement.querySelector('app-customer-home')).not.toBeNull();
    expect(heading()).toBe('Rezervace pečiva');
    expect(TestBed.inject(Title).getTitle()).toBe('Pekárna – rezervace pečiva');
  });

  it('/admin vykreslí interní část', async () => {
    await harness.navigateByUrl('/admin');

    expect(harness.fixture.nativeElement.querySelector('app-admin-home')).not.toBeNull();
    expect(harness.fixture.nativeElement.querySelector('app-customer-home')).toBeNull();
    expect(heading()).toBe('Interní část');
  });

  it('/admin bez přihlášení přesměruje na přihlášení', async () => {
    getMe.mockImplementation(() => throwError(() => new Error('401')));

    await harness.navigateByUrl('/admin');

    expect(heading()).toBe('Přihlášení');
    expect(TestBed.inject(Title).getTitle()).toBe('Přihlášení – Pekárna');
  });

  it('neznámá adresa vykreslí českou stránku 404 s odkazem na úvod', async () => {
    const page = await harness.navigateByUrl('/neexistuje', NotFound);

    expect(page).toBeInstanceOf(NotFound);
    expect(heading()).toBe('Stránka nenalezena');
    const back = harness.fixture.nativeElement.querySelector('a[href="/"]') as HTMLAnchorElement | null;
    expect(back?.textContent?.trim()).toBe('Zpět na úvodní stránku');
  });

  it('neznámá adresa pod /admin také skončí na 404', async () => {
    await harness.navigateByUrl('/admin/neexistuje');

    expect(heading()).toBe('Stránka nenalezena');
  });

  it('všechny kořenové routy se načítají líně', () => {
    expect(routes.every((r) => r.loadChildren || r.loadComponent)).toBe(true);
    expect(routes.map((r) => r.path)).toEqual(['admin', '', '**']);
  });
});
