import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AUTH_CONFIG, loadAuthConfig, SESSION_TTL_SECONDS } from './auth-config.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { AuthService } from './auth.service.js';

/**
 * Přihlášení personálu (`/api/auth/login|logout`, `/api/me`) a globální `AuthGuard`:
 * všechny endpointy vyžadují přihlášení, pokud nejsou označené `@Public()`.
 *
 * Továrny se v režimu preview (`npm run api:spec`) nevolají, takže generování OpenAPI
 * `JWT_SECRET` nepotřebuje; běžící API bez něj nenastartuje.
 */
@Module({
  imports: [
    JwtModule.registerAsync({
      useFactory: () => ({
        secret: loadAuthConfig().jwtSecret,
        signOptions: { algorithm: 'HS256', expiresIn: SESSION_TTL_SECONDS },
        // Jen HS256: token s jiným algoritmem (např. `none`) se odmítne.
        verifyOptions: { algorithms: ['HS256'] },
      }),
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    { provide: AUTH_CONFIG, useFactory: () => loadAuthConfig() },
    { provide: APP_GUARD, useClass: AuthGuard },
  ],
})
export class AuthModule {}
