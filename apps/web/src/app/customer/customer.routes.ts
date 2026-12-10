import { Routes } from '@angular/router';
import { CustomerHome } from './customer-home';
import { CustomerLayout } from './customer-layout';

export const customerRoutes: Routes = [
  {
    path: '',
    component: CustomerLayout,
    children: [{ path: '', pathMatch: 'full', title: 'Pekárna – rezervace pečiva', component: CustomerHome }],
  },
];
