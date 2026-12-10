import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Rozcestník interní části. Výdej, telefonická objednávka a plán výroby přibudou ve Fázi 4–6. */
@Component({
  selector: 'app-admin-home',
  template: `
    <h1 class="text-3xl font-bold">Interní část</h1>
    <p class="mt-4 text-lg">Výdej, telefonické objednávky a plán výroby tu budou brzy.</p>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminHome {}
