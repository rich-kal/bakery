import { provideHttpClient, withFetch, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, provideBrowserGlobalErrorListeners, provideZonelessChangeDetection } from '@angular/core';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideApiConfiguration } from '@pekarna/api-client/api-configuration';
import { authInterceptor } from './admin/auth/auth.interceptor';
import { routes } from './app.routes';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(routes, withComponentInputBinding()),
    // 401 z interního API = vypršelé přihlášení → přihlašovací stránka (veřejné /api/public/** se netýká).
    provideHttpClient(withFetch(), withInterceptors([authInterceptor])),
    // Cesty v OpenAPI už obsahují prefix `/api`; API je na stejném originu (dev proxy, v produkci reverzní proxy).
    provideApiConfiguration(''),
  ],
};
