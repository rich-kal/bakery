import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink, RouterOutlet } from '@angular/router';

/** Rámec interní části pro tablet a PC u pultu. */
@Component({
  selector: 'app-admin-layout',
  imports: [RouterLink, RouterOutlet],
  template: `
    <div class="flex min-h-dvh flex-col">
      <header class="border-b border-line bg-surface-raised">
        <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-2">
          <a routerLink="/admin" class="inline-flex min-h-touch items-center text-xl font-bold no-underline">
            Pekárna – interní část
          </a>
          <a routerLink="/" class="inline-flex min-h-touch items-center">Web pro zákazníky</a>
        </div>
      </header>
      <main class="mx-auto w-full max-w-5xl flex-1 px-4 py-6">
        <router-outlet />
      </main>
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminLayout {}
