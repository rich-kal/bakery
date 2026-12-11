import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  OnInit,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  PublicService,
  type BakeryInfoDto,
  type CatalogProductDto,
  type CreatePublicOrderDto,
  type DayAvailabilityDto,
  type OrderCreatedDto,
} from '@pekarna/api-client';
import { Subject, catchError, finalize, forkJoin, map, of, startWith, switchMap } from 'rxjs';
import {
  formatCzk,
  formatDayLong,
  formatDayMonth,
  formatPhone,
  formatTime,
  formatWeekday,
  previousDay,
} from './order/format';
import { describeOrderError, type OrderFailure } from './order/order-errors';
import { emailValidator } from './order/email';
import { czechPhoneValidator } from './order/phone';

/** Nejvíc kusů jednoho výrobku v objednávce (shodné s API, `MAX_QUANTITY`). */
export const MAX_QUANTITY = 50;

type LoadState = 'loading' | 'ready' | 'error';

/** Výsledek načtení nabídky dne: výrobky, nebo chyba (třeba den mezitím prošel uzávěrkou). */
type CatalogResult = { date: string; products: CatalogProductDto[] } | { date: string; error: true };

/**
 * Zákaznická objednávka na jedné obrazovce (mobile-first, i pro starší lidi):
 * den → výdejní okno → pečivo → kontakt → odeslat. Po odeslání velký kód rezervace a shrnutí.
 *
 * Data jen přes generovaného klienta (`PublicService`). Dny bere z `availability` (jen objednatelné,
 * tedy před uzávěrkou, otevřené a ne zavřené), výdejní okna a kontakt z `bakery`, nabídku z `catalog`.
 * Pravidla (uzávěrka, kapacita, dostupnost) rozhoduje API; formulář jen předchází zbytečným chybám.
 */
@Component({
  selector: 'app-customer-home',
  imports: [ReactiveFormsModule],
  templateUrl: './customer-home.html',
  // Prvek, na který se přesune focus (Tab, chyba), nesmí skončit pod přilepeným souhrnem dole.
  styles: `
    :host input,
    :host button,
    :host [tabindex] {
      scroll-margin-bottom: 10rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CustomerHome implements OnInit {
  private readonly api = inject(PublicService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);

  protected readonly formatCzk = formatCzk;
  protected readonly formatWeekday = formatWeekday;
  protected readonly formatDayMonth = formatDayMonth;
  protected readonly formatDayLong = formatDayLong;
  protected readonly formatTime = formatTime;
  protected readonly formatPhone = formatPhone;

  readonly form = new FormGroup({
    pickupDate: new FormControl('', { nonNullable: true, validators: Validators.required }),
    pickupSlot: new FormControl('', { nonNullable: true, validators: Validators.required }),
    customerName: new FormControl('', {
      nonNullable: true,
      validators: [Validators.required, Validators.maxLength(100), Validators.pattern(/\S/)],
    }),
    phone: new FormControl('', { nonNullable: true, validators: [Validators.required, czechPhoneValidator] }),
    email: new FormControl('', { nonNullable: true, validators: [emailValidator, Validators.maxLength(254)] }),
    consent: new FormControl(false, { nonNullable: true, validators: Validators.requiredTrue }),
    /** Honeypot: člověk pole nevidí ani neslyší, vyplní ho jen bot. */
    website: new FormControl('', { nonNullable: true }),
  });

  /** Stav formuláře a hodnoty jako signály (pro součet, nápovědu a stav tlačítka). */
  private readonly formStatus = toSignal(this.form.statusChanges.pipe(startWith(this.form.status)), {
    requireSync: true,
  });
  private readonly formValue = toSignal(this.form.valueChanges.pipe(map(() => this.form.getRawValue())), {
    initialValue: this.form.getRawValue(),
  });

  readonly bakery = signal<BakeryInfoDto | null>(null);
  /** Objednatelné dny, nejbližší první. */
  readonly days = signal<DayAvailabilityDto[]>([]);
  /** Zítřek podle API (`availability.from` bez parametru = zítra v Europe/Prague). */
  readonly tomorrow = signal<string | null>(null);
  readonly daysState = signal<LoadState>('loading');

  readonly products = signal<CatalogProductDto[]>([]);
  readonly catalogState = signal<LoadState>('loading');
  /** Počty kusů podle `productId`; chybí = 0. */
  readonly quantities = signal<Readonly<Record<string, number>>>({});

  readonly submitting = signal(false);
  readonly failure = signal<OrderFailure | null>(null);
  readonly created = signal<OrderCreatedDto | null>(null);
  /** Zákazník zkusil odeslat neúplnou objednávku: ukázat chyby i u skupin (okno, pečivo). */
  readonly attempted = signal(false);

  private readonly catalogRequests = new Subject<string>();
  private readonly codeHeading = viewChild<ElementRef<HTMLElement>>('codeHeading');
  private readonly failureBox = viewChild<ElementRef<HTMLElement>>('failureBox');
  private readonly formRef = viewChild<ElementRef<HTMLFormElement>>('formRef');

  readonly items = computed(() =>
    this.products()
      .map((p) => ({ product: p, quantity: this.quantities()[p.id] ?? 0 }))
      .filter((i) => i.quantity > 0),
  );
  readonly totalHalere = computed(() => this.items().reduce((sum, i) => sum + i.product.priceHalere * i.quantity, 0));
  readonly totalPieces = computed(() => this.items().reduce((sum, i) => sum + i.quantity, 0));

  /** Co ještě chybí k odeslání (nápověda u zakázaného tlačítka). */
  readonly missing = computed(() => {
    this.formStatus();
    const v = this.formValue();
    const c = this.form.controls;
    const missing: string[] = [];
    if (!v.pickupDate) missing.push('den');
    if (!v.pickupSlot) missing.push('čas vyzvednutí');
    if (this.totalPieces() === 0) missing.push('pečivo');
    if (c.customerName.invalid) missing.push('jméno');
    if (c.phone.invalid) missing.push('telefon');
    if (c.email.invalid) missing.push('správný e-mail');
    if (c.consent.invalid) missing.push('souhlas');
    return missing;
  });
  /** Chyby skupin se ukážou až po pokusu odeslat (u polí po opuštění pole). */
  readonly slotError = computed(() => this.attempted() && !this.formValue().pickupSlot);
  readonly productsError = computed(() => this.attempted() && this.totalPieces() === 0);

  readonly canSubmit = computed(
    () => this.formStatus() === 'VALID' && this.totalPieces() > 0 && this.catalogState() === 'ready',
  );

  /** Telefon pekárny pro zobrazení, nebo null. */
  readonly bakeryPhone = computed(() => {
    const phone = this.bakery()?.phone;
    return phone ? formatPhone(phone) : null;
  });

  readonly selectedSlotLabel = computed(() => this.slotLabel(this.formValue().pickupSlot));

  constructor() {
    this.catalogRequests
      .pipe(
        switchMap((date) =>
          this.api.getCatalog({ date }).pipe(
            map((c): CatalogResult => ({ date, products: c.products })),
            catchError(() => of<CatalogResult>({ date, error: true })),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => this.applyCatalog(result));

    this.form.controls.pickupDate.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((date) => this.loadCatalog(date));
  }

  ngOnInit(): void {
    this.loadDays();
  }

  /** Načte informace o pekárně a objednatelné dny; předvybere nejbližší den. */
  loadDays(): void {
    this.daysState.set('loading');
    forkJoin({ bakery: this.api.getBakeryInfo(), availability: this.api.getAvailability() })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ bakery, availability }) => {
          this.bakery.set(bakery);
          this.tomorrow.set(availability.from);
          const days = availability.days.filter((d) => d.orderable);
          this.days.set(days);
          this.daysState.set('ready');

          const slot = this.form.controls.pickupSlot;
          if (slot.value && !bakery.pickupSlots.some((s) => s.id === slot.value)) slot.setValue('');

          const date = this.form.controls.pickupDate;
          if (days.some((d) => d.date === date.value)) {
            this.loadCatalog(date.value);
          } else if (days[0]) {
            date.setValue(days[0].date); // spustí načtení nabídky
          } else {
            date.setValue('');
            this.products.set([]);
          }
        },
        error: () => this.daysState.set('error'),
      });
  }

  loadCatalog(date: string): void {
    if (!date) return;
    this.catalogState.set('loading');
    this.catalogRequests.next(date);
  }

  private applyCatalog(result: CatalogResult): void {
    if (result.date !== this.form.controls.pickupDate.value) return;
    if ('error' in result) {
      this.catalogState.set('error');
      return;
    }
    this.products.set(result.products);
    // Ponechá jen výrobky, které se ten den pečou, a nejvýš tolik kusů, kolik zbývá.
    const current = this.quantities();
    const next: Record<string, number> = {};
    for (const p of result.products) {
      const q = Math.min(current[p.id] ?? 0, this.maxQuantity(p));
      if (q > 0) next[p.id] = q;
    }
    this.quantities.set(next);
    this.catalogState.set('ready');
  }

  maxQuantity(product: CatalogProductDto): number {
    return Math.max(0, Math.min(product.remaining ?? MAX_QUANTITY, MAX_QUANTITY));
  }

  quantity(product: CatalogProductDto): number {
    return this.quantities()[product.id] ?? 0;
  }

  /** Text u šedého „+“: proč víc kusů nejde. */
  limitText(product: CatalogProductDto): string {
    if (this.maxQuantity(product) === 0) return 'Vyprodáno.';
    if (product.remaining !== null && product.remaining <= MAX_QUANTITY) return 'Víc už nezbývá.';
    return `Najednou nejvýš ${MAX_QUANTITY} ks, víc po telefonu.`;
  }

  /** Zákazník změnil objednávku: stará chybová hláška už neplatí. */
  clearFailure(): void {
    if (this.failure()) this.failure.set(null);
  }

  change(product: CatalogProductDto, delta: number): void {
    this.clearFailure();
    const q = Math.min(Math.max(this.quantity(product) + delta, 0), this.maxQuantity(product));
    this.quantities.update((all) => {
      const next = { ...all };
      if (q > 0) next[product.id] = q;
      else delete next[product.id];
      return next;
    });
  }

  slotLabel(id: string): string {
    return this.bakery()?.pickupSlots.find((s) => s.id === id)?.label ?? id;
  }

  /** Chyba u pole se ukáže až po opuštění pole (nebo po pokusu odeslat). */
  showError(name: 'customerName' | 'phone' | 'email' | 'consent'): boolean {
    const control = this.form.controls[name];
    return control.invalid && control.touched;
  }

  submit(): void {
    if (this.submitting()) return; // ochrana proti dvojkliku
    if (!this.canSubmit()) {
      if (this.catalogState() !== 'ready') return; // nabídka se teprve načítá
      this.form.markAllAsTouched();
      this.attempted.set(true);
      afterNextRender(() => this.focusFirstProblem(), { injector: this.injector });
      return;
    }
    const v = this.form.getRawValue();
    const body: CreatePublicOrderDto = {
      pickupDate: v.pickupDate,
      pickupSlot: v.pickupSlot,
      items: this.items().map((i) => ({ productId: i.product.id, quantity: i.quantity })),
      customerName: v.customerName.trim(),
      phone: v.phone.trim(),
      consent: true,
      ...(v.email.trim() ? { email: v.email.trim() } : {}),
      ...(v.website ? { website: v.website } : {}),
    };

    this.submitting.set(true);
    this.failure.set(null);
    this.api
      .createPublicOrder({ body })
      .pipe(
        finalize(() => this.submitting.set(false)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (order) => {
          this.created.set(order);
          afterNextRender(
            () => {
              // Potvrzení je kratší než formulář: posunout na začátek a focus na kód (čtečka ho přečte).
              const code = this.codeHeading()?.nativeElement;
              code?.closest('section')?.scrollIntoView?.({ block: 'start' });
              code?.focus({ preventScroll: true });
            },
            { injector: this.injector },
          );
        },
        error: (error: unknown) => this.handleFailure(describeOrderError(error, this.bakeryPhone())),
      });
  }

  /**
   * Focus na první chybu v pořadí formuláře: nevybraná skupina (den, okno), pečivo, pak pole.
   * Tlačítko je jen `aria-disabled`, takže čtečka nápovědu slyší a klik dovede k chybě.
   */
  private focusFirstProblem(): void {
    const form = this.formRef()?.nativeElement;
    if (!form) return;
    const c = this.form.controls;
    const target =
      (c.pickupDate.invalid && form.querySelector<HTMLElement>('input[name="pickupDate"]')) ||
      (c.pickupSlot.invalid && form.querySelector<HTMLElement>('input[name="pickupSlot"]')) ||
      (this.totalPieces() === 0 && form.querySelector<HTMLElement>('#products-title')) ||
      form.querySelector<HTMLElement>('[aria-invalid="true"]');
    target?.focus();
  }

  private handleFailure(failure: OrderFailure): void {
    this.failure.set(failure);
    if (failure.field === 'phone') {
      this.form.controls.phone.setErrors({ phone: true });
      this.form.controls.phone.markAsTouched();
    }
    if (failure.followUp === 'reloadCatalog') this.loadCatalog(this.form.controls.pickupDate.value);
    if (failure.followUp === 'reloadDays') this.loadDays();
    afterNextRender(() => this.failureBox()?.nativeElement.focus(), { injector: this.injector });
  }

  /** Nová objednávka: kontakt zůstane vyplněný (stejné zařízení, nejspíš stejný člověk). */
  startOver(): void {
    this.created.set(null);
    this.attempted.set(false);
    this.failure.set(null);
    this.quantities.set({});
    this.form.controls.pickupSlot.reset('');
    this.loadDays();
  }

  cutoffText(order: OrderCreatedDto): string | null {
    const bakery = this.bakery();
    if (!bakery) return null;
    return `${formatDayLong(previousDay(order.pickupDate))}, ${formatTime(bakery.cutoffTime)}`;
  }
}
