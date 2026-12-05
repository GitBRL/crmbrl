import { describe, expect, it } from 'vitest';

import type { ConflitoDeReuniao } from '../atividades/atividades.api';
import { avisoDeConflitos, linhasDeConflito } from './conflitos';

const em = (hora: number) => new Date(2026, 11, 7, hora, 0).toISOString();
const reuniao: ConflitoDeReuniao = {
  id: 'a1',
  tipo: 'REUNIAO',
  titulo: 'Reunião com a Ana',
  inicioEm: em(10),
  fimEm: em(11),
};
const google: ConflitoDeReuniao = {
  id: 'google:9f3a',
  tipo: 'OCUPADO_GOOGLE',
  titulo: 'Ocupado (Google)',
  inicioEm: em(10),
  fimEm: em(11),
};

describe('conflitos', () => {
  it('reunião do CRM mostra o título; horário ocupado no Google mostra "Ocupado no Google"', () => {
    expect(linhasDeConflito([reuniao, google])).toEqual([
      'Reunião com a Ana (10:00 às 11:00)',
      'Ocupado no Google (10:00 às 11:00)',
    ]);
  });

  it('o dono vê o título do evento do Google', () => {
    expect(linhasDeConflito([{ ...google, titulo: 'Dentista' }])).toEqual([
      'Dentista (Google) (10:00 às 11:00)',
    ]);
  });

  it('o aviso conta os conflitos', () => {
    expect(avisoDeConflitos([google])).toContain('Ocupado no Google');
    expect(avisoDeConflitos([reuniao, google])).toContain('2 reuniões');
  });
});
