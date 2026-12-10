import { Routes } from '@angular/router';
import { AdminHome } from './admin-home';
import { AdminLayout } from './admin-layout';

/** Interní část. Přihlášení a guard přibudou ve Fázi 4. */
export const adminRoutes: Routes = [
  {
    path: '',
    component: AdminLayout,
    children: [{ path: '', pathMatch: 'full', title: 'Interní část – Pekárna', component: AdminHome }],
  },
];
