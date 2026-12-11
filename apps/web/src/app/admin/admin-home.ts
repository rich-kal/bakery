import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

/** Rozcestník interní části. Výdej a telefonická objednávka přibudou v dalších issues. */
@Component({
  selector: 'app-admin-home',
  imports: [RouterLink],
  template: `
    <h1 class="text-3xl font-bold">Interní část</h1>
    <ul class="mt-6 flex flex-col gap-3 text-lg">
      <li><a routerLink="/admin/vyroba" class="btn-primary">Plán výroby na zítřek</a></li>
    </ul>
    <p class="mt-6 text-lg text-ink-muted">Výdej a telefonické objednávky tu budou brzy.</p>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminHome {}
