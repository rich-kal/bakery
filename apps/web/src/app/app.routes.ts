import { Routes } from '@angular/router';

/**
 * Kořenové routy. Zákaznická (`/`) i interní (`/admin`) část se načítají líně,
 * takže zákazník na mobilu nestahuje kód administrace.
 */
export const routes: Routes = [
  {
    path: 'admin',
    loadChildren: () => import('./admin/admin.routes').then((m) => m.adminRoutes),
  },
  {
    path: '',
    loadChildren: () => import('./customer/customer.routes').then((m) => m.customerRoutes),
  },
  {
    path: '**',
    title: 'Stránka nenalezena – Pekárna',
    loadComponent: () => import('./not-found/not-found').then((m) => m.NotFound),
  },
];
