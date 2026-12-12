import { BadRequestException, Body, Controller, DynamicModule, Global, HttpCode, Module, Put } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { IsISO8601 } from 'class-validator';
import { Public } from '../auth/decorators.js';
import { Clock } from './clock.js';

/**
 * Pevný, nastavitelný čas pro e2e testy (Playwright): API i web musí věřit stejnému „teď“,
 * jinak by „zítra“, uzávěrka a dnešní výdej závisely na dni, kdy test běží.
 *
 * Zapíná se jen proměnnou `TEST_CLOCK_NOW` (ISO okamžik) a jen při `NODE_ENV=test`.
 * V jiném režimu (hlavně `production`) API s `TEST_CLOCK_NOW` nenastartuje: zapomenutá
 * proměnná na serveru by jinak zastavila čas pro uzávěrku a umožnila ho měnit zvenku.
 */
export const TEST_CLOCK_ENV = 'TEST_CLOCK_NOW';

export class TestClockConfigError extends Error {}

/** Počáteční čas testovacích hodin, nebo null (běžný provoz se systémovým časem). */
export function loadTestClockStart(env: NodeJS.ProcessEnv = process.env): Date | null {
  const raw = env[TEST_CLOCK_ENV]?.trim();
  if (!raw) return null;
  if (env['NODE_ENV'] !== 'test') {
    throw new TestClockConfigError(
      `${TEST_CLOCK_ENV} je jen pro e2e testy a vyžaduje NODE_ENV=test (teď NODE_ENV=${env['NODE_ENV'] ?? ''}). ` +
        'Na serveru ji nenastavuj.',
    );
  }
  const start = parseInstant(raw);
  if (!start)
    throw new TestClockConfigError(`Neplatné ${TEST_CLOCK_ENV}=${raw}, očekávám ISO okamžik s časovou zónou.`);
  return start;
}

/** ISO okamžik včetně zóny (`Z` nebo `+01:00`), jinak null: bez zóny by čas závisel na TZ procesu. */
function parseInstant(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Hodiny stojí na nastaveném okamžiku, dokud je test neposune (`set`). */
export class SettableClock extends Clock {
  private instant: Date;

  constructor(start: Date) {
    super();
    this.instant = new Date(start.getTime());
  }

  now(): Date {
    return new Date(this.instant.getTime());
  }

  set(instant: Date): void {
    this.instant = new Date(instant.getTime());
  }
}

export class SetTestClockDto {
  /** Nový „teď“ jako ISO okamžik se zónou, např. `2030-03-06T10:00:00+01:00`. */
  @IsISO8601({ strict: true, strictSeparator: true })
  now!: string;
}

/**
 * `PUT /api/test/clock`: posune čas API (test „den vyzvednutí“). Controller se zaregistruje
 * jen s `TEST_CLOCK_NOW` (viz `TestClockModule.forRoot`), v OpenAPI ani v klientovi není.
 */
@ApiExcludeController()
@Public()
@Controller('test/clock')
export class TestClockController {
  constructor(private readonly clock: SettableClock) {}

  @Put()
  @HttpCode(200)
  set(@Body() dto: SetTestClockDto): { now: string } {
    const instant = parseInstant(dto.now);
    if (!instant) throw new BadRequestException('Neplatný čas, očekávám ISO okamžik se zónou.');
    this.clock.set(instant);
    return { now: this.clock.now().toISOString() };
  }
}

/**
 * Náhrada `ClockModule` v e2e režimu: globální `Clock` = `SettableClock` a controller pro posun času.
 * `AppModule` ho použije jen, když `loadTestClockStart` vrátí čas (tj. `NODE_ENV=test`).
 */
@Global()
@Module({})
export class TestClockModule {
  static forRoot(start: Date): DynamicModule {
    return {
      module: TestClockModule,
      providers: [
        { provide: SettableClock, useValue: new SettableClock(start) },
        { provide: Clock, useExisting: SettableClock },
      ],
      controllers: [TestClockController],
      exports: [Clock],
    };
  }
}
