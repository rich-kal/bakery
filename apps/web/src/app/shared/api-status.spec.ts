import { TestBed } from '@angular/core/testing';
import { HealthService, type HealthDto } from '@pekarna/api-client';
import { NEVER, Observable, of, throwError } from 'rxjs';
import { ApiStatus } from './api-status';

describe('ApiStatus', () => {
  async function render(response: Observable<HealthDto>): Promise<HTMLElement> {
    const getHealth = vi.fn(() => response);
    TestBed.configureTestingModule({
      providers: [{ provide: HealthService, useValue: { getHealth } }],
    });
    const fixture = TestBed.createComponent(ApiStatus);
    await fixture.whenStable();
    expect(getHealth).toHaveBeenCalledOnce();
    return fixture.nativeElement as HTMLElement;
  }

  function status(el: HTMLElement): HTMLElement {
    const node = el.querySelector<HTMLElement>('[role="status"]');
    expect(node).not.toBeNull();
    return node!;
  }

  it('API odpoví ok → „Systém v pořádku“', async () => {
    const el = await render(of({ status: 'ok' }));

    expect(status(el).textContent?.trim()).toBe('Systém v pořádku');
    expect(status(el).dataset['state']).toBe('ok');
  });

  it('API nedostupné (chyba požadavku) → „Systém nedostupný“ bez technických detailů', async () => {
    const el = await render(throwError(() => new Error('Http failure response for /api/health: 504 Gateway Timeout')));

    expect(status(el).textContent?.trim()).toBe('Systém nedostupný');
    expect(status(el).dataset['state']).toBe('down');
    expect(el.textContent).not.toMatch(/504|http|error/i);
  });

  it('před odpovědí ukazuje, že se stav ověřuje', async () => {
    const el = await render(NEVER);

    expect(status(el).textContent?.trim()).toBe('Ověřuji stav systému…');
  });
});
