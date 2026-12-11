import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { finalize } from 'rxjs';
import { LOGIN_PATH, Session } from './auth/session';

/** Rámec interní části pro tablet a PC u pultu. Při tisku se hlavička skryje. */
@Component({
  selector: 'app-admin-layout',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="flex min-h-dvh flex-col">
      <header class="border-b border-line bg-surface-raised print:hidden">
        <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2">
          <a routerLink="/admin" class="inline-flex min-h-touch items-center text-xl font-bold no-underline">
            Pekárna – interní část
          </a>
          <nav aria-label="Interní část" class="flex flex-wrap items-center gap-x-4">
            <a
              routerLink="/admin/vyroba"
              routerLinkActive="font-bold"
              ariaCurrentWhenActive="page"
              class="inline-flex min-h-touch items-center"
              >Plán výroby</a
            >
          </nav>
          @if (session.user(); as user) {
            <div class="flex flex-wrap items-center gap-x-3">
              <p data-testid="current-user">
                <span class="font-semibold">{{ user.name }}</span>
                <span class="text-ink-muted"> ({{ session.roleLabel() }})</span>
              </p>
              <button type="button" class="btn-secondary" (click)="logout()" [disabled]="loggingOut()">Odhlásit</button>
            </div>
          }
        </div>
      </header>
      <main class="mx-auto w-full max-w-5xl flex-1 px-4 py-6 print:max-w-none print:p-0">
        <router-outlet />
      </main>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLayout {
  protected readonly session = inject(Session);
  private readonly router = inject(Router);
  protected readonly loggingOut = signal(false);

  logout(): void {
    this.loggingOut.set(true);
    this.session
      .logout()
      .pipe(finalize(() => this.loggingOut.set(false)))
      .subscribe(() => void this.router.navigateByUrl(LOGIN_PATH));
  }
}
