import type { Routes } from '@angular/router';

/** Rotas de `/agenda` (carregadas sob demanda por app.routes.ts). */
export const ROTAS_AGENDA: Routes = [
  {
    path: '',
    loadComponent: () => import('./agenda').then((m) => m.Agenda),
  },
];
