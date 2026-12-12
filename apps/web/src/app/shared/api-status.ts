import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HealthService } from '@pekarna/api-client/services/health.service';

export type ApiState = 'checking' | 'ok' | 'down';

const LABELS: Record<ApiState, string> = {
  checking: 'Ověřuji stav systému…',
  ok: 'Systém v pořádku',
  down: 'Systém nedostupný',
};

/**
 * Stav API v patičce (`GET /api/health` přes generovaného klienta).
 * Chyba sítě nebo API se ošetří a ukáže jako „Systém nedostupný“, bez technických detailů.
 */
@Component({
  selector: 'app-api-status',
  template: `
    <p role="status" class="inline-flex min-h-touch items-center gap-2" [attr.data-state]="state()">
      <span
        aria-hidden="true"
        class="inline-block size-3 rounded-full"
        [class.bg-ok]="state() === 'ok'"
        [class.bg-danger]="state() === 'down'"
        [class.bg-line]="state() === 'checking'"
      ></span>
      {{ label() }}
    </p>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ApiStatus implements OnInit {
  private readonly health = inject(HealthService);
  private readonly destroyRef = inject(DestroyRef);

  readonly state = signal<ApiState>('checking');

  ngOnInit(): void {
    this.health
      .getHealth()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (res) => this.state.set(res.status === 'ok' ? 'ok' : 'down'),
        error: () => this.state.set('down'),
      });
  }

  label(): string {
    return LABELS[this.state()];
  }
}
