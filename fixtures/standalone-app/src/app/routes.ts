import { HomeComponent } from './home.component';

export const APP_ROUTES = [
  { path: '', component: HomeComponent },
  {
    path: 'lazy',
    loadComponent: () => import('./lazy/lazy.component').then((m) => m.LazyComponent),
  },
];
