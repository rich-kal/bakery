import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Úvodní stránka zákazníka. Výběr dne, okna a pečiva přibude ve Fázi 3. */
@Component({
  selector: 'app-customer-home',
  template: `
    <h1 class="text-3xl font-bold">Rezervace pečiva</h1>
    <p class="mt-4">Zarezervujte si chleba a pečivo na zítřek bez telefonování. Zaplatíte při vyzvednutí.</p>
    <p class="mt-4 text-ink-muted">Objednávání spouštíme už brzy.</p>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerHome {}
