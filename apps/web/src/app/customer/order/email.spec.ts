import { FormControl } from '@angular/forms';
import { emailValidator } from './email';

describe('e-mail ve formuláři (nepovinný, s doménou jako API)', () => {
  it.each(['', '   ', 'jana@example.cz', 'j.novakova+pekarna@mail.example.com'])('platný: „%s“', (email) =>
    expect(emailValidator(new FormControl(email))).toBeNull(),
  );

  it.each(['a@b', 'jana@example', 'jana@example.c', 'jana', 'jana@', '@example.cz', 'ja na@example.cz'])(
    'neplatný: %s',
    (email) => expect(emailValidator(new FormControl(email))).toEqual({ email: true }),
  );
});
