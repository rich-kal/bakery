import { Routes } from '@angular/router';
import { AdminHome } from './admin-home';
import { AdminLayout } from './admin-layout';
import { authGuard } from './auth/auth.guard';
import { LoginPage } from './auth/login-page';

/** Interní část. Vše kromě přihlášení je za guardem (`GET /api/me`). */
export const adminRoutes: Routes = [
  { path: 'prihlaseni', title: 'Přihlášení – Pekárna', component: LoginPage },
  {
    path: '',
    component: AdminLayout,
    canActivate: [authGuard],
    children: [
      { path: '', pathMatch: 'full', title: 'Interní část – Pekárna', component: AdminHome },
      {
        path: 'vydej',
        title: 'Výdej – Pekárna',
        loadComponent: () => import('./pickup/pickup-page').then((m) => m.PickupPage),
      },
      {
        path: 'vyroba',
        title: 'Plán výroby – Pekárna',
        loadComponent: () => import('./production/production-page').then((m) => m.ProductionPage),
      },
    ],
  },
];
