import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { AuthService } from '@pekarna/api-client';
import { authInterceptor } from './auth.interceptor';
import { Session } from './session';

@Component({ selector: 'app-dummy', template: '' })
class Dummy {}

describe('authInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let router: Router;
  let session: { clear: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    session = { clear: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([
          { path: 'admin/vyroba', component: Dummy },
          { path: 'admin/prihlaseni', component: Dummy },
        ]),
        { provide: Session, useValue: session },
        { provide: AuthService, useValue: {} },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
    router = TestBed.inject(Router);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/admin/vyroba?datum=2026-12-12');
  });

  afterEach(() => backend.verify());

  function call(url: string, status: number): unknown {
    let error: unknown;
    http.get(url).subscribe({ error: (e: unknown) => (error = e) });
    backend.expectOne(url).flush({}, { status, statusText: 'x' });
    return error;
  }

  it('401 z interního API: zapomene uživatele a přesměruje na přihlášení s návratem; chyba jde dál', async () => {
    const navigate = vi.spyOn(router, 'navigate').mockResolvedValue(true);

    const error = call('/api/production?date=2026-12-12', 401);

    expect(error).toBeDefined();
    expect(session.clear).toHaveBeenCalledOnce();
    expect(navigate).toHaveBeenCalledWith(['/admin/prihlaseni'], {
      queryParams: { navrat: '/admin/vyroba?datum=2026-12-12' },
    });
  });

  it.each(['/api/auth/login', '/api/me', '/api/public/catalog'])('%s: 401 nechá být', (url) => {
    const navigate = vi.spyOn(router, 'navigate');

    call(url, 401);

    expect(session.clear).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('jiné chyby nepřesměrují', () => {
    const navigate = vi.spyOn(router, 'navigate');

    call('/api/production', 500);
    call('/api/production', 403);

    expect(session.clear).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
  });
});
