import type { Routes } from '@angular/router';

/** Rotas de `/prospeccao` (carregadas sob demanda): lista e detalhe de uma prospecção. */
export const ROTAS_PROSPECCAO: Routes = [
  {
    path: '',
    loadComponent: () => import('./prospeccao').then((m) => m.Prospeccao),
  },
  {
    path: ':id',
    title: 'Prospecção',
    loadComponent: () => import('./detalhe-prospeccao').then((m) => m.DetalheProspeccaoPagina),
  },
];
