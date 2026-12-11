import { DomainError } from './errors.js';

/** Ověří, že `value` je nezáporné celé číslo (počet kusů). */
export function assertPieces(value: number, name: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new DomainError('INVALID_ARGUMENT', `${name} musí být nezáporné celé číslo, je ${value}.`, { [name]: value });
  }
}
