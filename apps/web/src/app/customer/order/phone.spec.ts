import { FormControl } from '@angular/forms';
import { czechPhoneValidator, isValidCzechPhone } from './phone';

describe('telefon ve formuláři (stejná pravidla jako API)', () => {
  it.each(['777123456', '777 123 456', '+420 777 123 456', '00420777123456', '420777123456', '(777) 123-456'])(
    'platné: %s',
    (phone) => expect(isValidCzechPhone(phone)).toBe(true),
  );

  it.each(['12345', '077123456', '177123456', '7771234567', '+421777123456', 'telefon'])('neplatné: %s', (phone) =>
    expect(isValidCzechPhone(phone)).toBe(false),
  );

  it('validátor nechá prázdnou hodnotu na required', () => {
    expect(czechPhoneValidator(new FormControl(''))).toBeNull();
    expect(czechPhoneValidator(new FormControl('12345'))).toEqual({ phone: true });
    expect(czechPhoneValidator(new FormControl(' 777 123 456 '))).toBeNull();
  });
});
