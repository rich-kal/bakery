import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';
import { ApiStatus } from '../shared/api-status';

/** Rámec zákaznické části: mobile-first, základní písmo 18 px. */
@Component({
  selector: 'app-customer-layout',
  imports: [ApiStatus, RouterLink, RouterOutlet],
  template: `
    <div class="flex min-h-dvh flex-col text-customer">
      <header class="border-b border-line bg-surface-raised">
        <div class="mx-auto flex max-w-content items-center px-4 py-2">
          <a routerLink="/" class="inline-flex min-h-touch items-center text-xl font-bold no-underline">Pekárna</a>
        </div>
      </header>
      <main class="mx-auto w-full max-w-content flex-1 px-4 py-6">
        <router-outlet />
      </main>
      <footer
        class="flex flex-wrap items-center justify-center gap-x-6 border-t border-line px-4 py-4 text-center text-ink-muted"
      >
        <app-api-status />
        <a routerLink="/admin" class="inline-flex min-h-touch items-center">Pro personál</a>
      </footer>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerLayout {}
