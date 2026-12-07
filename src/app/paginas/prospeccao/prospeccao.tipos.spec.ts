import {
  descreverDuracao,
  horarioDeEnvioPadrao,
  horarioTemDia,
  podeCancelar,
  podePausar,
  podeRetomar,
  progressoDaProspeccao,
  rotuloDoMotivo,
} from './prospeccao.tipos';
import { erroDoObjetivo, rotuloDoCanal } from './campos-prospeccao';
import { erroDoHorario, erroDoNome } from './janela-prospeccao-lote';
import { quandoVaiEnviar } from './janela-prospeccao-contato';
import { canalDeProspeccao, resumoDeProspeccao } from './dados-de-teste';

describe('regras puras da prospecção (R31.27)', () => {
  it('motivos em português; código desconhecido aparece como veio', () => {
    expect(rotuloDoMotivo('opt_out')).toBe('Pediu para não receber mensagens');
    expect(rotuloDoMotivo('prospectado_recentemente')).toBe('Prospectado há pouco tempo');
    expect(rotuloDoMotivo('codigo_novo')).toBe('codigo_novo');
    expect(rotuloDoMotivo(null)).toBe('');
  });

  it('objetivo de 10 a 600 caracteres', () => {
    expect(erroDoObjetivo('')).toContain('Escreva');
    expect(erroDoObjetivo('curto')).toContain('pelo menos 10');
    expect(erroDoObjetivo('x'.repeat(601))).toContain('no máximo 600');
    expect(erroDoObjetivo('Convidar para o Salus de 18/12')).toBeNull();
  });

  it('nome obrigatório e horário com algum dia aberto', () => {
    expect(erroDoNome('  ')).toContain('Dê um nome');
    expect(erroDoNome('Convite')).toBeNull();
    expect(erroDoHorario({ fusoHorario: 'America/Sao_Paulo', dias: {} })).toContain(
      'pelo menos um dia',
    );
    expect(erroDoHorario(horarioDeEnvioPadrao())).toBeNull();
    expect(horarioTemDia(horarioDeEnvioPadrao())).toBe(true);
    // Qualquer horário: todos os dias, 24 horas.
    expect(Object.keys(horarioDeEnvioPadrao().dias).sort()).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
    ]);
    expect(horarioDeEnvioPadrao().dias['0']).toEqual([{ inicio: '00:00', fim: '24:00' }]);
  });

  it('progresso, ações permitidas por situação e duração', () => {
    expect(progressoDaProspeccao(resumoDeProspeccao())).toBe(50);
    expect(progressoDaProspeccao(resumoDeProspeccao({ total: 0 }))).toBe(0);
    expect(progressoDaProspeccao(resumoDeProspeccao({ pendentes: undefined, enviados: 3 }))).toBe(
      30,
    );
    expect(podePausar('EM_ANDAMENTO')).toBe(true);
    expect(podePausar('PAUSADA')).toBe(false);
    expect(podeRetomar('PAUSADA')).toBe(true);
    expect(podeCancelar('CONCLUIDA')).toBe(false);
    expect(podeCancelar('PAUSADA')).toBe(true);
    expect(descreverDuracao(150)).toBe('cerca de 2 h 30 min');
    expect(descreverDuracao(20)).toBe('cerca de 20 min');
    expect(descreverDuracao(0.2)).toBe('menos de 1 minuto');
    expect(descreverDuracao(60 * 49)).toBe('cerca de 2 dias');
    expect(descreverDuracao(null)).toBe('');
  });

  it('rótulo do canal com o que resta hoje e quando a IA vai enviar', () => {
    expect(rotuloDoCanal(canalDeProspeccao({ tipo: 'WHATSAPP_OFICIAL', restanteHoje: 1 }))).toBe(
      'WhatsApp Vendas · Oficial · resta 1 hoje',
    );
    expect(rotuloDoCanal(canalDeProspeccao())).toBe('WhatsApp Vendas · restam 42 hoje');
    const agora = new Date(2026, 11, 2, 10, 0);
    expect(quandoVaiEnviar(new Date(2026, 11, 2, 14, 30).toISOString(), agora)).toBe('às 14:30');
    expect(quandoVaiEnviar(new Date(2026, 11, 3, 9, 0).toISOString(), agora)).toContain('em ');
    expect(quandoVaiEnviar('lixo', agora)).toBe('');
  });
});
