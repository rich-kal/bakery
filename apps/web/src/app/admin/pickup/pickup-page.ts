import { DOCUMENT } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  type AfterViewInit,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { PickupService, type OrderStatus, type PickupListDto, type PickupOrderDto } from '@pekarna/api-client';
import { Observable, Subscription } from 'rxjs';
import { isUnauthenticated } from '../auth/session';
import { formatDayLong, isCalendarDate } from '../production/dates';
import {
  filterOrders,
  findByFullCode,
  formatPrice,
  groupBySlot,
  isCountryPrefixOnly,
  pragueNow,
  statusLabel,
  summarize,
} from './pickup-view';

/** Hodiny obrazovky výdeje (v testech se podstrčí pevný čas). */
export const PICKUP_CLOCK = new InjectionToken<() => Date>('PICKUP_CLOCK', {
  providedIn: 'root',
  factory: () => () => new Date(),
});

/** Jak často se posune „teď“ (zvýraznění okna) a obnoví seznam (telefonické objednávky přes den). */
export const TICK_MS = 30_000;
export const REFRESH_EVERY_TICKS = 2;

type Action = 'pickup' | 'undo';

const STATUS_BADGE: Record<OrderStatus, string> = {
  NEW: 'border-ink bg-surface-raised text-ink',
  PICKED_UP: 'border-ok bg-ok text-on-brand',
  NO_SHOW: 'border-danger bg-surface-raised text-danger',
  CANCELLED: 'border-ink-muted bg-surface-raised text-ink-muted',
};

const SEARCH_ID = 'pickup-search';

/**
 * Výdej u pultu (`/admin/vydej`, volitelně `?datum=`): objednávky dne podle výdejního okna,
 * průběžné hledání (kód, jméno bez diakritiky, telefon) a velká tlačítka Vyzvednuto / Vrátit.
 * Stav se změní hned po klepnutí (optimisticky); když API odmítne, vrátí se a ukáže se proč.
 *
 * Seznam se drží ve vlastním signálu (ne v `rxResource`): když selže pravidelné obnovení,
 * zůstane vidět poslední úspěšný seznam a jen se ukáže hláška; časovač zkouší dál.
 */
@Component({
  selector: 'app-pickup-page',
  imports: [RouterLink],
  template: `
    <div class="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h1 class="text-3xl font-bold">
        Výdej
        @if (shownDate(); as date) {
          <span class="block text-2xl font-semibold first-letter:uppercase">
            @if (isToday()) {
              dnes,
            }
            {{ formatDayLong(date) }}
          </span>
        }
      </h1>
      @if (!isToday() && view()) {
        <a routerLink="." class="btn-secondary">Zpět na dnešek</a>
      }
    </div>

    @if (invalidDate()) {
      <div class="mt-6 rounded-lg border-2 border-danger bg-surface-raised p-4" role="alert">
        <p class="font-semibold text-danger">Datum v adrese není platné.</p>
        <p class="mt-2"><a routerLink=".">Ukázat dnešní výdej</a></p>
      </div>
    } @else {
      <div class="sticky top-0 z-10 -mx-4 mt-4 border-b border-line bg-surface px-4 pt-2 pb-3">
        <label [for]="searchId" class="block text-lg font-semibold">Hledat: kód, jméno nebo telefon</label>
        <input
          #search
          [id]="searchId"
          type="search"
          class="field mt-1 min-h-14 text-2xl"
          autocomplete="off"
          autocapitalize="characters"
          spellcheck="false"
          enterkeyhint="done"
          aria-describedby="pickup-search-hint"
          data-testid="pickup-search"
          [value]="query()"
          (input)="onInput(search.value)"
          (keydown.enter)="quickPickup($event)"
        />
        <p id="pickup-search-hint" class="mt-1 text-ink-muted" data-testid="pickup-search-hint">
          @if (isToday()) {
            Celý kód (4 znaky) a Enter označí objednávku jako vyzvednutou.
          } @else {
            Prohlížíte jiný den než dnes: Enter nic nevydává, vyzvednutí jen tlačítkem u objednávky.
          }
        </p>

        @if (view()) {
          <p class="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-xl" data-testid="pickup-summary">
            <span
              >Vyzvednuto
              <strong class="text-2xl tabular-nums" data-testid="summary-picked">{{ summary().pickedUp }}</strong></span
            >
            <span
              >Zbývá
              <strong class="text-2xl tabular-nums" data-testid="summary-remaining">{{
                summary().remaining
              }}</strong></span
            >
            @if (summary().noShow > 0) {
              <span class="text-danger"
                >Nevyzvednuto <strong class="text-2xl tabular-nums">{{ summary().noShow }}</strong></span
              >
            }
            <span class="text-ink-muted">z {{ summary().total }} objednávek</span>
          </p>
        }
        @if (prefixOnly()) {
          <p class="mt-1 font-semibold" data-testid="pickup-prefix-hint">
            Předvolbu +420 má každé číslo, proto se ukazují všechny objednávky. Pište dál číslo telefonu.
          </p>
        }
        <p class="mt-2 font-semibold empty:hidden" role="status" aria-live="polite" data-testid="pickup-announce">
          {{ announcement() }}
        </p>
        <div role="alert" class="empty:hidden" data-testid="pickup-search-alert">
          @if (searchAlert(); as text) {
            <p class="mt-2 rounded-lg border-2 border-danger bg-surface-raised px-4 py-2 font-semibold text-danger">
              {{ text }}
            </p>
          }
        </div>
        <div role="status" class="empty:hidden" data-testid="pickup-refresh-failed">
          @if (refreshFailed()) {
            <p class="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-warn-surface px-4 py-2 text-warn">
              <span class="font-semibold"
                >Seznam se nepodařilo obnovit, je vidět stav z {{ formatTime(loadedAt()) }}. Zkusím to znovu.</span
              >
              <button type="button" class="btn-secondary" (click)="reload()" [disabled]="loading()">Zkusit hned</button>
            </p>
          }
        </div>
      </div>

      @if (view(); as v) {
        @if (v.orders.length === 0) {
          <p class="mt-6 rounded-lg border-2 border-line bg-surface-raised p-6 text-lg" data-testid="pickup-empty">
            Na tento den nejsou žádné objednávky k výdeji.
          </p>
        } @else if (groups().length === 0) {
          <p class="mt-6 rounded-lg border-2 border-line bg-surface-raised p-6 text-lg" data-testid="pickup-no-match">
            Nic nenalezeno pro „{{ query() }}“.
          </p>
        } @else {
          @for (group of groups(); track group.slot) {
            <section
              class="mt-6 rounded-xl"
              [class.border-4]="group.timing === 'current'"
              [class.border-brand]="group.timing === 'current'"
              [class.p-3]="group.timing === 'current'"
              [attr.aria-labelledby]="'slot-' + $index"
              [attr.data-slot]="group.slot"
              [attr.data-timing]="group.timing"
            >
              <h2 [id]="'slot-' + $index" class="flex flex-wrap items-center gap-3 text-2xl font-bold">
                {{ group.label }}
                @if (group.timing === 'current') {
                  <span class="rounded-full bg-brand px-3 py-0.5 text-lg text-on-brand">Teď</span>
                } @else if (group.timing === 'past') {
                  <span class="text-lg font-normal text-ink-muted">(už skončilo)</span>
                }
              </h2>
              <ul class="mt-3 flex flex-col gap-3">
                @for (order of group.orders; track order.id) {
                  <li>
                    <article
                      tabindex="-1"
                      class="rounded-lg border-2 border-line p-4"
                      [class.bg-surface-raised]="order.status === 'NEW'"
                      [class.border-l-8]="order.status === 'PICKED_UP'"
                      [class.border-l-ok]="order.status === 'PICKED_UP'"
                      [attr.aria-labelledby]="'order-' + order.id"
                      [attr.data-order]="order.code"
                      [attr.data-status]="order.status"
                    >
                      <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                        <div>
                          <h3 [id]="'order-' + order.id" class="flex flex-wrap items-baseline gap-x-4">
                            <span class="font-mono text-4xl font-extrabold tracking-widest" data-testid="order-code">{{
                              order.code
                            }}</span>
                            <span class="text-2xl font-semibold">{{ order.customerName }}</span>
                          </h3>
                          <p class="mt-1 text-lg tabular-nums">
                            <span class="sr-only">Telefon </span>{{ order.phone }}
                          </p>
                        </div>
                        <p [class]="statusBadge(order.status)" data-testid="order-status">
                          {{ statusLabel(order.status) }}
                          @if (order.status === 'PICKED_UP' && order.pickedUpAt) {
                            v {{ formatTime(order.pickedUpAt) }}
                          }
                        </p>
                      </div>
                      <ul class="mt-3 text-lg" aria-label="Položky">
                        @for (item of order.items; track $index) {
                          <li>
                            <strong class="tabular-nums">{{ item.quantity }}&nbsp;{{ item.unit }}</strong>
                            {{ item.name }}
                          </li>
                        }
                      </ul>
                      <p class="mt-2 text-xl">
                        Celkem <strong class="tabular-nums">{{ formatPrice(order.totalHalere) }}</strong>
                      </p>
                      <div role="alert" class="empty:hidden">
                        @if (errors()[order.id]; as error) {
                          <p
                            class="mt-3 rounded-lg border-2 border-danger bg-surface-raised px-4 py-2 font-semibold text-danger"
                          >
                            {{ error }}
                          </p>
                        }
                      </div>
                      @if (order.status === 'NEW') {
                        <button
                          type="button"
                          class="btn-primary mt-4 min-h-14 w-full text-2xl"
                          data-testid="pickup-button"
                          [disabled]="pending().has(order.id)"
                          [attr.aria-label]="'Vyzvednuto: ' + order.code + ', ' + order.customerName"
                          (click)="pickup(order, $event)"
                        >
                          Vyzvednuto
                        </button>
                      } @else if (order.status === 'PICKED_UP') {
                        <button
                          type="button"
                          class="btn-secondary mt-4 min-h-14 w-full text-xl"
                          data-testid="undo-button"
                          [disabled]="pending().has(order.id)"
                          [attr.aria-label]="'Vrátit vyzvednutí: ' + order.code + ', ' + order.customerName"
                          (click)="undo(order, $event)"
                        >
                          Vrátit (vyzvednuto omylem)
                        </button>
                      }
                    </article>
                  </li>
                }
              </ul>
            </section>
          }
        }
        <p class="mt-6">
          <button type="button" class="btn-secondary" (click)="reload()" [disabled]="loading()">Obnovit seznam</button>
        </p>
      } @else if (sessionExpired()) {
        <p class="mt-6 text-lg" role="status">Přihlášení vypršelo, přesměrovávám na přihlášení…</p>
      } @else if (loadError()) {
        <div class="mt-6 rounded-lg border-2 border-danger bg-surface-raised p-4" role="alert">
          <p class="font-semibold text-danger">Objednávky se nepodařilo načíst.</p>
          <button type="button" class="btn-secondary mt-3" (click)="reload()">Zkusit znovu</button>
        </div>
      } @else {
        <p class="mt-6 text-lg" role="status">Načítám objednávky…</p>
      }
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PickupPage implements AfterViewInit {
  private readonly api = inject(PickupService);
  private readonly clock = inject(PICKUP_CLOCK);
  private readonly document = inject(DOCUMENT);

  /** Query parametr `?datum=YYYY-MM-DD` (binding routy). Bez něj dnešek podle API. */
  readonly datum = input<string>();

  readonly searchId = SEARCH_ID;
  readonly query = signal('');
  /** Objednávky, u kterých se právě čeká na API (tlačítko je vypnuté). */
  readonly pending = signal<ReadonlySet<string>>(new Set());
  /** Chyba u konkrétní objednávky, která zůstává v seznamu (id → text). */
  readonly errors = signal<Readonly<Record<string, string>>>({});
  /** Hláška nahoře pod hledáním (Enter bez celého kódu, objednávka mezitím zrušená…). */
  readonly searchAlert = signal('');
  readonly announcement = signal('');

  /** Poslední úspěšně načtený seznam (při selhání obnovení zůstává). */
  readonly view = signal<PickupListDto | null>(null);
  readonly loadedAt = signal(new Date(0));
  readonly loading = signal(false);
  readonly loadError = signal<unknown>(null);
  private loadSub: Subscription | null = null;
  /**
   * Počítadlo lokálních zápisů (začátek i konec každého Vyzvednuto/Vrátit). Seznam, jehož načítání
   * začalo před posledním zápisem, je zastaralý a nesmí přepsat optimistický ani uložený stav.
   */
  private writes = 0;
  /** Výsledek načtení se zahodil kvůli zápisu: načíst znovu, jakmile žádný zápis nečeká. */
  private reloadAfterWrites = false;
  private loadedDate: string | undefined = undefined;
  private readonly tick = signal(0);

  readonly invalidDate = computed(() => {
    const d = this.datum();
    return !!d && !isCalendarDate(d);
  });

  readonly sessionExpired = computed(() => isUnauthenticated(this.loadError()));
  readonly refreshFailed = computed(() => !!this.view() && !!this.loadError() && !this.sessionExpired());

  private readonly now = computed(() => {
    this.tick();
    return pragueNow(this.clock());
  });

  readonly shownDate = computed(() => this.view()?.date ?? (this.invalidDate() ? undefined : this.datum()));
  readonly isToday = computed(() => {
    const date = this.shownDate();
    return !date || date === this.now().date;
  });

  readonly matches = computed(() => filterOrders(this.view()?.orders ?? [], this.query()));
  readonly groups = computed(() => groupBySlot(this.matches(), this.isToday() ? this.now().minute : null));
  readonly summary = computed(() => summarize(this.view()?.orders ?? []));
  /** Dotaz je jen předvolba (+420): stejně jako API vyhoví všem, proto nápověda. */
  readonly prefixOnly = computed(() => isCountryPrefixOnly(this.query()));

  readonly formatDayLong = formatDayLong;
  readonly formatPrice = formatPrice;
  readonly statusLabel = statusLabel;

  constructor() {
    // Změna ?datum= = jiný den: zahodit starý seznam a načíst nový.
    effect(() => {
      const invalid = this.invalidDate();
      const date = this.datum() || undefined;
      untracked(() => {
        this.view.set(null);
        this.loadError.set(null);
        this.loadedDate = date;
        if (invalid) {
          this.loadSub?.unsubscribe();
          this.loading.set(false);
        } else {
          this.load();
        }
      });
    });
    const timer = setInterval(() => this.onTick(), TICK_MS);
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => {
      clearInterval(timer);
      this.loadSub?.unsubscribe();
    });
  }

  ngAfterViewInit(): void {
    this.focusSearch();
  }

  /** Časovač: posune „teď“ a každou minutu obnoví seznam, jen když se nic neukládá ani nenačítá. */
  onTick(): void {
    this.tick.update((t) => t + 1);
    if (
      this.tick() % REFRESH_EVERY_TICKS === 0 &&
      !this.invalidDate() &&
      this.pending().size === 0 &&
      !this.loading()
    ) {
      this.load(true);
    }
  }

  statusBadge(status: OrderStatus): string {
    return `rounded-full border-2 px-3 py-1 text-lg font-bold ${STATUS_BADGE[status]}`;
  }

  formatTime(at: string | Date): string {
    return new Intl.DateTimeFormat('cs-CZ', { timeZone: 'Europe/Prague', hour: 'numeric', minute: '2-digit' }).format(
      typeof at === 'string' ? new Date(at) : at,
    );
  }

  onInput(value: string): void {
    this.query.set(value);
    this.searchAlert.set('');
  }

  /**
   * Enter ve vyhledávání (rychlý výdej): vydá jen objednávku s celým kódem (4 znaky), ne „jedinou
   * shodu“ jména nebo části telefonu – ta může být jediná náhodou a vydala by cizí objednávku.
   * Pole se po úspěchu vyčistí, ale jen když v něm je pořád odeslaný text (prodavačka mezitím
   * mohla začít psát další kód). Jen pro dnešek.
   */
  quickPickup(event: Event): void {
    event.preventDefault();
    this.searchAlert.set('');
    const sent = this.query();
    if (!sent.trim() || !this.view()) {
      return;
    }
    if (!this.isToday()) {
      this.searchAlert.set('Enter vydává jen dnešní objednávky. U jiného dne použijte tlačítko u objednávky.');
      return;
    }
    const order = findByFullCode(this.view()?.orders ?? [], sent);
    if (!order) {
      this.searchAlert.set(
        this.matches().length === 0
          ? 'Žádná objednávka neodpovídá. Zkontrolujte kód.'
          : 'Enter vydává jen podle celého kódu (4 znaky). Dopište kód, nebo klepněte na Vyzvednuto u objednávky.',
      );
      return;
    }
    if (order.status !== 'NEW') {
      this.searchAlert.set(`Objednávka ${order.code} už je ve stavu „${statusLabel(order.status)}“.`);
      return;
    }
    this.run(order, 'pickup', this.api.markPickedUp({ id: order.id }), () => {
      if (this.query() === sent) {
        this.query.set('');
      }
    });
  }

  pickup(order: PickupOrderDto, event?: MouseEvent): void {
    this.moveFocus(order, event);
    this.run(order, 'pickup', this.api.markPickedUp({ id: order.id }));
  }

  undo(order: PickupOrderDto, event?: MouseEvent): void {
    this.moveFocus(order, event);
    this.run(order, 'undo', this.api.undoPickedUp({ id: order.id }));
  }

  reload(): void {
    this.errors.set({});
    this.searchAlert.set('');
    this.load();
  }

  /**
   * Načte seznam dne. Výsledek se použije, jen když během načítání neproběhl ani nečeká žádný
   * lokální zápis; jinak by starý seznam vrátil právě vydanou objednávku na „Čeká“ (a Enter by ji
   * vydal znovu). Zahozený výsledek se načte znovu, až zápisy doběhnou.
   * `fromTick`: pravidelné obnovení – po úspěchu smaže starou hlášku z dřívější akce nahoře.
   */
  private load(fromTick = false): void {
    this.loadSub?.unsubscribe();
    this.loading.set(true);
    const startedAt = this.writes;
    this.loadSub = this.api.getPickupList({ date: this.loadedDate }).subscribe({
      next: (list) => {
        if (this.writes !== startedAt || this.pending().size > 0) {
          this.loading.set(false);
          if (this.pending().size > 0) {
            this.reloadAfterWrites = true;
          } else {
            this.load(fromTick);
          }
          return;
        }
        if (fromTick) {
          this.searchAlert.set('');
        }
        this.view.set(list);
        this.loadedAt.set(this.clock());
        this.loadError.set(null);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        this.loadError.set(err);
        this.loading.set(false);
      },
    });
  }

  /**
   * Tlačítko po klepnutí zmizí (nahradí ho Vrátit / Vyzvednuto), focus by spadl na `body`.
   * Z klávesnice (Enter/mezera na tlačítku, `detail === 0`) jde focus do hledání pro dalšího
   * zákazníka. Po dotyku jde na kartu: focus v hledání by na tabletu pokaždé vysunul klávesnici.
   */
  private moveFocus(order: PickupOrderDto, event?: MouseEvent): void {
    if (!event || event.detail === 0) {
      this.focusSearch();
    } else {
      this.document.querySelector<HTMLElement>(`[data-order="${order.code}"]`)?.focus();
    }
  }

  private focusSearch(): void {
    this.document.getElementById(SEARCH_ID)?.focus();
  }

  /** Optimistická změna stavu: hned v seznamu, po odpovědi podle API, při chybě zpět. */
  private run(
    order: PickupOrderDto,
    action: Action,
    request: Observable<PickupOrderDto>,
    onSuccess?: () => void,
  ): void {
    if (this.pending().has(order.id)) {
      return;
    }
    const target: OrderStatus = action === 'pickup' ? 'PICKED_UP' : 'NEW';
    this.writes++;
    if (this.loading()) {
      // Rozběhnuté načtení by doběhlo se stavem před tímto zápisem: zrušit, načíst po zápisu.
      this.loadSub?.unsubscribe();
      this.loading.set(false);
      this.reloadAfterWrites = true;
    }
    this.setPending(order.id, true);
    this.setError(order.id, null);
    this.announcement.set('');
    this.replace({ ...order, status: target, pickedUpAt: action === 'pickup' ? this.clock().toISOString() : null });
    request.subscribe({
      next: (saved) => {
        this.replace(saved);
        this.settle(order.id);
        this.announcement.set(
          action === 'pickup'
            ? `${saved.code} (${saved.customerName}) vyzvednuto.`
            : `${saved.code} (${saved.customerName}) vráceno mezi čekající.`,
        );
        onSuccess?.();
      },
      error: (err: unknown) => {
        this.replace(order);
        if (isUnauthenticated(err)) {
          this.settle(order.id);
          return; // přesměrování řeší authInterceptor
        }
        const text = errorText(err, action);
        if (err instanceof HttpErrorResponse && (err.status === 409 || err.status === 404)) {
          // Stav se mezitím změnil jinde (jiný tablet, storno, job NO_SHOW): karta po obnovení
          // může zmizet, proto hláška nahoře a ne u karty.
          this.searchAlert.set(`${order.code} (${order.customerName}): ${text}`);
          this.reloadAfterWrites = true;
        } else {
          this.setError(order.id, text);
        }
        this.settle(order.id);
      },
    });
  }

  /** Zápis doběhl. Když už žádný nečeká a načtení se odložilo, načíst aktuální seznam. */
  private settle(id: string): void {
    this.writes++;
    this.setPending(id, false);
    if (this.pending().size === 0 && this.reloadAfterWrites) {
      this.reloadAfterWrites = false;
      this.load();
    }
  }

  private replace(order: PickupOrderDto): void {
    this.view.update((list) => list && { ...list, orders: list.orders.map((o) => (o.id === order.id ? order : o)) });
  }

  private setPending(id: string, on: boolean): void {
    this.pending.update((set) => {
      const next = new Set(set);
      if (on) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }

  private setError(id: string, text: string | null): void {
    this.errors.update((all) => {
      const next = { ...all };
      if (text) {
        next[id] = text;
      } else {
        delete next[id];
      }
      return next;
    });
  }
}

const FROM_LABEL: Partial<Record<string, string>> = {
  CANCELLED: 'je zrušená',
  NO_SHOW: 'je vedená jako nevyzvednutá',
  PICKED_UP: 'je už vyzvednutá',
  NEW: 'ještě nebyla vyzvednutá',
};

/** Srozumitelná hláška pro prodavačku podle odpovědi API. */
export function errorText(err: unknown, action: Action): string {
  if (!(err instanceof HttpErrorResponse)) {
    return 'Uložení se nepodařilo, zkuste to znovu.';
  }
  const body = (err.error ?? {}) as { code?: string; details?: { from?: string; reason?: string } };
  if (err.status === 409) {
    if (action === 'undo' && body.details?.reason === 'NOT_SAME_DAY') {
      return 'Vrátit jde jen v den vyzvednutí.';
    }
    const from = FROM_LABEL[body.details?.from ?? ''];
    const what = action === 'pickup' ? 'Vyzvednout nejde' : 'Vrátit nejde';
    return from
      ? `${what}: objednávka ${from}. Seznam je obnovený.`
      : `${what}: stav objednávky se změnil. Seznam je obnovený.`;
  }
  if (err.status === 404) {
    return 'Objednávka už neexistuje. Seznam je obnovený.';
  }
  if (err.status === 0) {
    return 'Bez spojení se serverem. Zkontrolujte připojení a zkuste to znovu.';
  }
  return 'Uložení se nepodařilo, zkuste to znovu.';
}
