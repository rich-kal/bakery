import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Rozcestník interní části. Telefonická objednávka přibude v dalším issue. */
@Component({
  selector: 'app-admin-home',
  imports: [RouterLink],
  template: `
    <h1 class="text-3xl font-bold">Interní část</h1>
    <ul class="mt-6 flex flex-col gap-3 text-lg">
      <li><a routerLink="/admin/vydej" class="btn-primary">Výdej u pultu</a></li>
      <li><a routerLink="/admin/vyroba" class="btn-primary">Plán výroby na zítřek</a></li>
    </ul>
    <p class="mt-6 text-lg text-ink-muted">Telefonické objednávky tu budou brzy.</p>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminHome {}
