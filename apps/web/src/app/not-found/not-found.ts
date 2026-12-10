import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found',
  imports: [RouterLink],
  template: `
    <main class="mx-auto flex min-h-dvh max-w-content flex-col justify-center px-4 py-10 text-customer">
      <p class="font-semibold text-ink-muted">Chyba 404</p>
      <h1 class="mt-2 text-3xl font-bold">Stránka nenalezena</h1>
      <p class="mt-4">Tahle stránka neexistuje. Možná jde o překlep v adrese nebo starý odkaz.</p>
      <p class="mt-8">
        <a routerLink="/" class="btn-primary">Zpět na úvodní stránku</a>
      </p>
    </main>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotFound {}
