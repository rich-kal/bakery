import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Post, Res, UseFilters, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiCookieAuth,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AUTH_CONFIG, type AuthConfig } from './auth-config.js';
import { AUTH_COOKIE, authCookieOptions, clearAuthCookieOptions } from './auth-cookie.js';
import { AuthErrorFilter } from './auth-error.filter.js';
import type { AuthUser } from './auth-user.js';
import { AuthErrorDto, LoginDto, UserDto } from './auth.dto.js';
import { AuthService } from './auth.service.js';
import { CurrentUser, Public } from './decorators.js';

/** Limit pokusů o přihlášení z jedné IP (skutečné IP klienta, viz `trust proxy`); vlastní čítač, nesdílí se s objednávkami. */
export const LOGIN_RATE_LIMIT = { limit: 5, ttl: 60_000 } as const;

@ApiTags('auth')
@Controller()
@UseFilters(AuthErrorFilter)
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    @Inject(AUTH_CONFIG) private readonly config: AuthConfig,
    @InjectPinoLogger(AuthController.name) private readonly logger: PinoLogger,
  ) {}

  @Public()
  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: LOGIN_RATE_LIMIT })
  @ApiOperation({
    operationId: 'login',
    summary: 'Přihlášení personálu e-mailem a heslem. Nastaví httpOnly cookie s JWT (12 h).',
  })
  @ApiOkResponse({ type: UserDto })
  @ApiBadRequestResponse({ type: AuthErrorDto, description: 'Chybí e-mail nebo heslo (VALIDATION_ERROR).' })
  @ApiUnauthorizedResponse({ type: AuthErrorDto, description: 'Špatný e-mail nebo heslo (INVALID_CREDENTIALS).' })
  @ApiTooManyRequestsResponse({
    type: AuthErrorDto,
    description: `Víc než ${LOGIN_RATE_LIMIT.limit} pokusů za minutu z jedné IP (TOO_MANY_REQUESTS).`,
  })
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response): Promise<UserDto> {
    try {
      const { user, token } = await this.auth.login(dto.email, dto.password);
      res.cookie(AUTH_COOKIE, token, authCookieOptions(this.config.secureCookie));
      this.logger.info({ event: 'auth.login', userId: user.id, role: user.role }, 'Přihlášení');
      return user;
    } catch (err) {
      // Bez e-mailu a bez rozlišení důvodu (neznámý účet vs. špatné heslo).
      this.logger.warn({ event: 'auth.login_failed' }, 'Neúspěšné přihlášení');
      throw err;
    }
  }

  @Public()
  @Post('auth/logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ operationId: 'logout', summary: 'Odhlášení: smaže přihlašovací cookie (funguje i s prošlou).' })
  @ApiNoContentResponse()
  logout(@Res({ passthrough: true }) res: Response): void {
    res.clearCookie(AUTH_COOKIE, clearAuthCookieOptions(this.config.secureCookie));
  }

  @Get('me')
  @ApiCookieAuth(AUTH_COOKIE)
  @ApiOperation({ operationId: 'getMe', summary: 'Přihlášený uživatel (podle cookie).' })
  @ApiOkResponse({ type: UserDto })
  @ApiUnauthorizedResponse({ type: AuthErrorDto, description: 'Nepřihlášený (UNAUTHENTICATED).' })
  me(@CurrentUser() user: AuthUser): UserDto {
    return user;
  }
}
