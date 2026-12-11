import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { Role } from '../generated/prisma/enums.js';
import { AUTH_ERROR_CODES, type AuthErrorCode } from './auth-error.js';

export class LoginDto {
  @ApiProperty({ example: 'prodej@pekarna.berich.cz', maxLength: 254 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(254)
  email!: string;

  // Horní mez: argon2 nad megabajtovým heslem by zbytečně pálil CPU.
  @ApiProperty({ format: 'password', maxLength: 200 })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  password!: string;
}

/** Přihlášený uživatel (odpověď na login a `GET /api/me`). */
export class UserDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Prodavačka' })
  name!: string;

  @ApiProperty({ example: 'prodej@pekarna.berich.cz' })
  email!: string;

  @ApiProperty({ enum: Role, enumName: 'Role', example: 'STAFF' })
  role!: Role;
}

/** Tělo chybové odpovědi přihlášení a autorizace (400/401/403/429/500/503). */
export class AuthErrorDto {
  @ApiProperty({ example: 401 })
  statusCode!: number;

  @ApiProperty({
    enum: AUTH_ERROR_CODES,
    enumName: 'AuthErrorCode',
    example: 'INVALID_CREDENTIALS',
    description:
      '401: INVALID_CREDENTIALS (login: špatný e-mail nebo heslo, nerozlišuje se), UNAUTHENTICATED (chybí nebo ' +
      'neplatí přihlašovací cookie; vrací každý neveřejný endpoint). 403: FORBIDDEN (chybí role). ' +
      '400: VALIDATION_ERROR (details.messages). 429: TOO_MANY_REQUESTS. 503: TEMPORARILY_UNAVAILABLE. ' +
      '500: INTERNAL_ERROR.',
  })
  code!: AuthErrorCode;

  @ApiProperty({ example: 'Nesprávný e-mail nebo heslo.' })
  message!: string;

  @ApiPropertyOptional({ type: 'object', additionalProperties: true, description: 'Např. { messages } u validace.' })
  details?: Record<string, unknown>;
}
