import { Global, Injectable, Module } from '@nestjs/common';

/**
 * Jediný zdroj aktuálního času v API. Doménové funkce dostávají `now` parametrem,
 * služby si ho berou odsud, takže v testech jde čas zafixovat (`overrideProvider(Clock)`).
 * Kalendářní „dnes/zítra“ z něj počítá doména (`pragueDate(now)`), vždy v Europe/Prague.
 */
export abstract class Clock {
  abstract now(): Date;
}

@Injectable()
export class SystemClock extends Clock {
  now(): Date {
    return new Date();
  }
}

/** Pevný čas pro testy (a ruční ověřování). */
export class FixedClock extends Clock {
  constructor(private readonly instant: Date) {
    super();
  }

  now(): Date {
    return new Date(this.instant.getTime());
  }
}

@Global()
@Module({
  providers: [{ provide: Clock, useClass: SystemClock }],
  exports: [Clock],
})
export class ClockModule {}
