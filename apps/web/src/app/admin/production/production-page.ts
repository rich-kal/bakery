import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { ProductionService } from '@pekarna/api-client';
import { catchError, forkJoin, map, of, throwError } from 'rxjs';
import { isUnauthenticated } from '../auth/session';
import { addDays, formatDayLong, formatDayShort, formatInstant, formatTimestamp, isCalendarDate } from './dates';
import { buildPlanView } from './production-view';

/**
 * Plán výroby (`/admin/vyroba?datum=`): hlavní obrazovka pekaře na tabletu a v tisku.
 * Bez `datum` ukáže výchozí den API (zítra v Europe/Prague). Čísla „rezerva“ a „napéct“
 * jsou z API, web je jen zobrazuje.
 */
@Component({
  selector: 'app-production-page',
  imports: [RouterLink],
  template: `
    <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h1 class="text-3xl font-bold print:text-4xl">
        Plán výroby
        @if (shownDate(); as date) {
          <span class="block text-2xl font-semibold first-letter:uppercase print:text-3xl">{{
            formatDayLong(date)
          }}</span>
        }
      </h1>
      <p class="hidden text-lg print:block">Vytištěno {{ formatTimestamp(printedAt()) }}</p>
    </div>

    <nav aria-label="Výběr dne" class="mt-4 flex flex-wrap items-center gap-3 print:hidden">
      @if (dayLink(-1); as prev) {
        <a routerLink="." [queryParams]="prev" class="btn-secondary">← Předchozí den</a>
      }
      <label class="flex items-center gap-2 font-semibold">
        <span>Datum</span>
        <input #picker type="date" class="field w-auto" [value]="shownDate() ?? ''" (change)="pickDate(picker.value)" />
      </label>
      @if (dayLink(1); as next) {
        <a routerLink="." [queryParams]="next" class="btn-secondary">Další den →</a>
      }
      <a routerLink="." class="btn-secondary">Zítra</a>
      <button type="button" class="btn-primary ml-auto" (click)="print()" [disabled]="!view()">Tisk</button>
    </nav>

    @if (invalidDate()) {
      <div class="mt-6 rounded-lg border-2 border-danger bg-surface-raised p-4" role="alert">
        <p class="font-semibold text-danger">Datum v adrese není platné.</p>
        <p class="mt-2"><a routerLink=".">Ukázat plán na zítřek</a></p>
      </div>
    } @else if (data.isLoading() && !view()) {
      <p class="mt-6 text-lg" role="status">Načítám plán výroby…</p>
    } @else if (sessionExpired()) {
      <p class="mt-6 text-lg" role="status">Přihlášení vypršelo, přesměrovávám na přihlášení…</p>
    } @else if (data.error()) {
      <div class="mt-6 rounded-lg border-2 border-danger bg-surface-raised p-4" role="alert">
        <p class="font-semibold text-danger">Plán výroby se nepodařilo načíst.</p>
        <button type="button" class="btn-secondary mt-3" (click)="reload()">Zkusit znovu</button>
      </div>
    } @else if (view(); as v) {
      <div class="mt-4 flex flex-col gap-2" data-testid="plan-status">
        @if (!v.open) {
          <p class="rounded-lg border-2 border-ink-muted bg-surface-raised px-4 py-3 text-lg font-semibold">
            V tento den má pekárna zavřeno. Rezerva na pult se nepeče.
          </p>
        }
        @if (v.locked) {
          <p class="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span
              class="inline-flex items-center rounded-full bg-ink px-4 py-1 text-lg font-bold text-surface-raised print:border-2 print:border-ink"
              data-testid="locked-badge"
              >Plán uzamčen</span
            >
            <span>Uzávěrka byla {{ formatInstant(v.cutoffAt) }}. Zákazníci už objednávat nemohou.</span>
          </p>
          @if (v.afterCutoffProducts > 0) {
            <p class="rounded-lg bg-warn-surface px-4 py-2 font-semibold text-warn" data-testid="after-cutoff-note">
              Po uzávěrce přibyly objednávky (zvýrazněné řádky). Jsou už započtené v čísle Napéct.
            </p>
          }
        } @else if (v.open) {
          <p data-testid="open-note">
            <span class="font-semibold">Plán ještě není uzamčen.</span>
            Zákazníci mohou objednávat do {{ formatInstant(v.cutoffAt) }}, čísla se mohou změnit.
          </p>
        }
      </div>

      @if (v.rows.length === 0) {
        <p class="mt-6 rounded-lg border-2 border-line bg-surface-raised p-6 text-lg" data-testid="empty-plan">
          Na tento den není co péct: žádný výrobek se nepeče a nikdo nic neobjednal.
        </p>
      } @else {
        <!-- Na úzkém mobilu se posouvá jen tabulka, ne celá stránka (relative: i caption sr-only zůstane uvnitř). -->
        <div class="relative mt-6 overflow-x-auto print:mt-4 print:overflow-visible">
          <table
            class="w-full min-w-[44rem] border-collapse text-left text-base print:min-w-0"
            [class.table-fixed]="v.historyDates.length > 0"
            data-testid="plan-table"
          >
            <caption class="sr-only">
              Plán výroby na
              {{
                formatDayLong(v.date)
              }}
            </caption>
            <!--
              Pevné šířky (table-fixed): historie dostane skoro polovinu, aby se vešla na tablet (736 px)
              i na A4 (703 px) bez posunu. V tisku je popisek rezervy skrytý a „napéct“ větší.
            -->
            <colgroup>
              <col [class]="v.historyDates.length > 0 ? 'w-[16%] print:w-[15%]' : ''" />
              <col [class]="v.historyDates.length > 0 ? 'w-[13%]' : ''" />
              <col [class]="v.historyDates.length > 0 ? 'w-[13%] print:w-[10%]' : ''" />
              <col [class]="v.historyDates.length > 0 ? 'w-[11%] print:w-[16%]' : ''" />
            </colgroup>
            @if (v.historyDates.length > 0) {
              <colgroup class="bg-surface">
                @for (d of v.historyDates; track d) {
                  <col class="w-[11.75%] print:w-[11.5%]" />
                }
              </colgroup>
            }
            <thead>
              <tr class="border-b-2 border-ink align-bottom">
                <th scope="col" [attr.rowspan]="v.historyDates.length > 0 ? 2 : null" class="py-2 pr-2">Výrobek</th>
                <th scope="col" [attr.rowspan]="v.historyDates.length > 0 ? 2 : null" class="px-1.5 py-2 text-right">
                  Objednáno
                </th>
                <th scope="col" [attr.rowspan]="v.historyDates.length > 0 ? 2 : null" class="px-1.5 py-2 text-right">
                  Rezerva
                </th>
                <th scope="col" [attr.rowspan]="v.historyDates.length > 0 ? 2 : null" class="px-1.5 py-2 text-right">
                  Napéct
                </th>
                @if (v.historyDates.length > 0) {
                  <th
                    scope="colgroup"
                    [attr.colspan]="v.historyDates.length"
                    class="border-l-2 border-line px-1 pt-2 text-center text-base font-semibold"
                  >
                    Historie stejných dnů
                    <span class="block text-base font-normal text-ink-muted"
                      >objednáno / vyzvednuto / nevyzvednuto</span
                    >
                  </th>
                }
              </tr>
              @if (v.historyDates.length > 0) {
                <tr class="border-b-2 border-ink">
                  @for (d of v.historyDates; track d; let first = $first) {
                    <th
                      scope="col"
                      class="px-1 pb-2 text-center text-base font-semibold whitespace-nowrap"
                      [class.border-l-2]="first"
                      [class.border-line]="first"
                    >
                      {{ formatDayShort(d) }}
                    </th>
                  }
                </tr>
              }
            </thead>
            <tbody>
              @for (row of v.rows; track row.productId) {
                <tr
                  class="border-b border-line align-middle break-inside-avoid"
                  [class.bg-warn-surface]="row.orderedAfterCutoff > 0"
                  [attr.data-after-cutoff]="row.orderedAfterCutoff > 0 ? 'true' : null"
                >
                  <th scope="row" class="py-3 pr-1.5 text-lg font-semibold print:text-base">
                    {{ row.name }}
                    @if (!row.onBakeDay) {
                      <span class="block text-base font-normal text-ink-muted">ten den se nepeče, jen objednávky</span>
                    }
                  </th>
                  <td class="px-1.5 py-3 text-right text-xl tabular-nums print:text-2xl" data-col="ordered">
                    {{ row.ordered }}
                    @if (row.orderedAfterCutoff > 0) {
                      <span class="block text-base leading-tight font-bold text-warn" data-col="after-cutoff">
                        z toho {{ row.orderedAfterCutoff }} po uzávěrce
                      </span>
                    }
                  </td>
                  <td class="px-1.5 py-3 text-right text-xl tabular-nums print:text-2xl" data-col="buffer">
                    {{ row.buffer }}
                    <span class="block text-base leading-tight text-ink-muted print:hidden">{{ row.bufferHint }}</span>
                  </td>
                  <td class="px-1.5 py-3 text-right" data-col="to-bake">
                    <span class="text-4xl leading-none font-extrabold tabular-nums print:text-5xl">{{
                      row.toBake
                    }}</span>&ngsp;<span class="text-base text-ink-muted print:block">{{ row.unit }}</span>
                  </td>
                  @for (day of row.history; track $index; let first = $first) {
                    <td
                      class="px-1 py-3 text-center text-base tabular-nums print:px-0.5 print:text-sm"
                      [class.border-l-2]="first"
                      [class.border-line]="first"
                      data-col="history"
                    >
                      @if (day) {
                        <span class="sr-only">objednáno </span>{{ day.ordered
                        }}<span aria-hidden="true" class="px-px text-ink-muted">/</span><wbr /><span class="sr-only"
                          >, vyzvednuto </span
                        >{{ day.pickedUp }}<span aria-hidden="true" class="px-px text-ink-muted">/</span><wbr /><span
                          class="sr-only"
                          >, nevyzvednuto </span
                        ><span [class.font-bold]="day.noShow > 0" [class.text-danger]="day.noShow > 0">{{
                          day.noShow
                        }}</span>
                      } @else {
                        <span aria-hidden="true">–</span><span class="sr-only">bez údajů</span>
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        </div>
        @if (!v.historyAvailable) {
          <p class="mt-3 text-ink-muted print:hidden" role="status">Historii se nepodařilo načíst, plán platí.</p>
        }
      }
    }
  `,
  host: { '(window:beforeprint)': 'printedAt.set(now())' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProductionPage {
  private readonly production = inject(ProductionService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  /** Query parametr `?datum=YYYY-MM-DD` (binding routy). */
  readonly datum = input<string>();

  readonly invalidDate = computed(() => {
    const d = this.datum();
    return !!d && !isCalendarDate(d);
  });

  readonly data = rxResource({
    params: () => (this.invalidDate() ? undefined : { date: this.datum() || undefined }),
    stream: ({ params }) =>
      forkJoin({
        plan: this.production.getProductionPlan(params),
        // Historie je doplněk: když selže, plán se ukáže i bez ní. 401 ale ne: tu řeší authInterceptor.
        history: this.production
          .getProductionHistory(params)
          .pipe(catchError((err: unknown) => (isUnauthenticated(err) ? throwError(() => err) : of(null)))),
      }).pipe(map(({ plan, history }) => buildPlanView(plan, history))),
  });

  /** Přihlášení vypršelo: authInterceptor přesměrovává na přihlášení, chyba se neukazuje. */
  readonly sessionExpired = computed(() => isUnauthenticated(this.data.error()));

  readonly view = computed(() => (this.data.hasValue() ? this.data.value() : null));

  /** Zobrazený den: z odpovědi API, během načítání z URL. */
  readonly shownDate = computed(() => this.view()?.date ?? (this.invalidDate() ? undefined : this.datum()));

  readonly printedAt = signal(this.now());

  readonly formatDayLong = formatDayLong;
  readonly formatDayShort = formatDayShort;
  readonly formatInstant = formatInstant;
  readonly formatTimestamp = formatTimestamp;

  now(): Date {
    return new Date();
  }

  dayLink(offset: number): Record<string, string> | null {
    const date = this.shownDate();
    return date ? { datum: addDays(date, offset) } : null;
  }

  pickDate(value: string): void {
    if (isCalendarDate(value)) {
      void this.router.navigate([], { queryParams: { datum: value } });
    }
  }

  print(): void {
    this.printedAt.set(this.now());
    this.document.defaultView?.print();
  }

  reload(): void {
    this.data.reload();
  }
}
