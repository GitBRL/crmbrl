import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ErroApi } from '../../../nucleo/api/erro-api';
import { entrarComo } from '../../../nucleo/sessao/sessao-de-teste';
import { AtendimentoApi } from '../../atendimento/atendimento.api';
import { AtendimentoConfigApi } from '../atendimento/atendimento.api';
import type { TemplateDoCanal } from '../canais/canais.modelos';
import { VARIAVEIS } from '../atendimento/dados-de-teste';
import { FollowUpSdr } from './follow-up-sdr';
import {
  erroDaEspera,
  erroDoHorarioProprio,
  erroDoTextoDaTentativa,
  errosDoRascunho,
  esperaEmMinutos,
  followUpPadrao,
  montarFollowUp,
  montarTemplateFollowUp,
  mudouFollowUp,
  rascunhoDoFollowUp,
} from './follow-up';
import { SdrConfigApi } from './sdr.api';
import type { CanalSdr, ConfiguracaoFollowUp } from './sdr.tipos';

const texto = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
const NOMES = VARIAVEIS.map((v) => v.nome);

describe('Lógica do follow-up do SDR', () => {
  it('espera: converte a unidade e confere de 5 minutos a 30 dias', () => {
    expect(esperaEmMinutos(2, 'horas')).toBe(120);
    expect(esperaEmMinutos('3', 'dias')).toBe(4320);
    expect(esperaEmMinutos('', 'dias')).toBeNull();
    expect(esperaEmMinutos('1.5', 'horas')).toBeNaN();
    expect(erroDaEspera(4, 'minutos')).toContain('5 minutos a 30 dias');
    expect(erroDaEspera(31, 'dias')).toContain('30 dias');
    expect(erroDaEspera(30, 'dias')).toBeNull();
    expect(erroDaEspera('', 'horas')).toBe('Informe a espera.');
    expect(erroDaEspera(0, 'horas')).toContain('inteiro');
  });

  it('texto: instrução de 3 a 600, texto fixo de 2 a 1000 e variável desconhecida', () => {
    const ia = { modo: 'IA' as const, instrucao: 'ab', texto: '' };
    expect(erroDoTextoDaTentativa(ia, NOMES)).toContain('3 a 600');
    expect(erroDoTextoDaTentativa({ ...ia, instrucao: 'Retome leve' }, NOMES)).toBeNull();
    const fixo = { modo: 'TEXTO' as const, instrucao: '', texto: 'Oi {{contato.primeiroNome}}!' };
    expect(erroDoTextoDaTentativa(fixo, NOMES)).toBeNull();
    expect(erroDoTextoDaTentativa({ ...fixo, texto: 'Oi {{xpto}}' }, NOMES)).toContain('{{xpto}}');
    expect(erroDoTextoDaTentativa({ ...fixo, texto: 'Oi {{xpto}}' }, null)).toBeNull();
    expect(erroDoTextoDaTentativa({ ...fixo, texto: 'a' }, NOMES)).toContain('2 a 1.000');
  });

  it('horário próprio exige um dia aberto e intervalos válidos', () => {
    expect(erroDoHorarioProprio({ fusoHorario: 'America/Sao_Paulo', dias: {} })).toContain('Abra');
    expect(
      erroDoHorarioProprio({
        fusoHorario: 'America/Sao_Paulo',
        dias: { '1': [{ inicio: '10:00', fim: '09:00' }] },
      }),
    ).toContain('depois do início');
    expect(
      erroDoHorarioProprio({
        fusoHorario: 'America/Sao_Paulo',
        dias: { '1': [{ inicio: '08:00', fim: '12:00' }] },
      }),
    ).toBeNull();
  });

  it('o padrão do contrato é válido e o PATCH reproduz a configuração', () => {
    const padrao = followUpPadrao();
    expect(padrao.ativo).toBe(false);
    const r = rascunhoDoFollowUp(padrao);
    expect(errosDoRascunho(r, NOMES)).toEqual([]);
    expect(r.tentativas.map((t) => [t.espera, t.unidade])).toEqual([
      [1, 'horas'],
      [1, 'dias'],
      [3, 'dias'],
    ]);
    expect(montarFollowUp(r)).toEqual(padrao);
    expect(mudouFollowUp(r, padrao)).toBe(false);
    expect(mudouFollowUp({ ...r, ativo: true }, padrao)).toBe(true);
  });

  it('o corpo só leva os campos do modo e a janela só no horário próprio', () => {
    const r = rascunhoDoFollowUp({
      ...followUpPadrao(),
      horario: {
        tipo: 'PROPRIO',
        janela: {
          fusoHorario: 'America/Sao_Paulo',
          dias: { '1': [{ inicio: '08:00', fim: '18:00' }] },
        },
      },
    });
    const corpo = montarFollowUp(r);
    expect(corpo.tentativas[0]).toEqual({
      esperaMinutos: 60,
      modo: 'IA',
      instrucao: expect.any(String),
    });
    expect('texto' in corpo.tentativas[0]).toBe(false);
    expect('instrucao' in corpo.tentativas[2]).toBe(false);
    expect(corpo.horario.janela?.dias['1']).toHaveLength(1);
    expect(montarFollowUp({ ...r, horarioTipo: 'CANAL' }).horario).toEqual({ tipo: 'CANAL' });
  });

  it('errosDoRascunho junta o que falta corrigir', () => {
    const r = rascunhoDoFollowUp(followUpPadrao());
    const ruim = {
      ...r,
      tentativas: [{ ...r.tentativas[0], espera: 1, unidade: 'minutos' as const, instrucao: '' }],
      aoTerminarEspera: '',
    };
    const erros = errosDoRascunho(ruim, NOMES);
    expect(erros).toHaveLength(3);
    expect(erros[0]).toContain('Tentativa 1');
    expect(erros[2]).toContain('Ao terminar');
    expect(errosDoRascunho({ ...r, tentativas: [] }, NOMES)[0]).toContain('1 a 5');
  });

  it('template: variáveis do corpo só quando existem', () => {
    expect(montarTemplateFollowUp('retomada', 'pt_BR', [])).toEqual({
      nome: 'retomada',
      idioma: 'pt_BR',
    });
    expect(montarTemplateFollowUp('retomada', 'pt_BR', [' {{contato.primeiroNome}} '])).toEqual({
      nome: 'retomada',
      idioma: 'pt_BR',
      variaveis: { corpo: ['{{contato.primeiroNome}}'] },
    });
  });
});

describe('Aba Follow-up do SDR', () => {
  const CANAIS: CanalSdr[] = [
    { canalId: 'c1', nome: 'WhatsApp Vendas', tipo: 'WHATSAPP', ativo: true, modo: 'AUTOMATICO' },
    {
      canalId: 'c2',
      nome: 'Oficial BRL',
      tipo: 'WHATSAPP_OFICIAL',
      ativo: true,
      modo: 'AUTOMATICO',
      templateFollowUp: null,
    },
    {
      canalId: 'c3',
      nome: 'Oficial parado',
      tipo: 'WHATSAPP_OFICIAL',
      ativo: true,
      modo: 'DESLIGADO',
    },
  ];
  const TEMPLATE = {
    id: 't1',
    nome: 'retomada',
    idioma: 'pt_BR',
    categoria: 'MARKETING',
    status: 'APPROVED',
    usavel: true,
    motivoIndisponivel: null,
    cabecalho: null,
    corpo: { texto: 'Oi {{1}}, ainda quer saber dos cursos?', variaveis: ['1'] },
    rodape: null,
    botoes: [],
    sincronizadoEm: '2026-12-01T00:00:00.000Z',
  } as unknown as TemplateDoCanal;

  let api: Record<string, ReturnType<typeof vi.fn>>;
  let fixture: ComponentFixture<FollowUpSdr>;
  let raiz: HTMLElement;
  const esperar = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
    await fixture.whenStable();
  };
  const botao = (rotulo: string) =>
    (rotulo === 'Salvar'
      ? raiz.querySelector('button[type=submit]')
      : Array.from(raiz.querySelectorAll('button')).find((b) =>
          texto(b).startsWith(rotulo),
        )) as HTMLButtonElement;
  const escrever = async (el: HTMLInputElement | HTMLTextAreaElement, valor: string) => {
    el.value = valor;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await esperar();
  };

  beforeEach(async () => {
    const configuracao = { followUp: followUpPadrao(), baseVersao: 1, atualizadoEm: '' };
    api = {
      geral: vi.fn(() =>
        Promise.resolve({ iaConfigurada: true, modelosDisponiveis: [], configuracao }),
      ),
      canais: vi.fn(() => Promise.resolve(CANAIS)),
      salvarGeral: vi.fn((corpo: { followUp: ConfiguracaoFollowUp }) =>
        Promise.resolve({ ...configuracao, followUp: corpo.followUp }),
      ),
      definirTemplateFollowUp: vi.fn(() => Promise.resolve({})),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SdrConfigApi, useValue: api },
        {
          provide: AtendimentoConfigApi,
          useValue: { variaveis: () => Promise.resolve(VARIAVEIS) },
        },
        {
          provide: AtendimentoApi,
          useValue: {
            templatesDoCanal: vi.fn(() =>
              of({
                suportado: true,
                janelaAberta: false,
                janelaAte: null,
                aviso: null,
                sincronizadoEm: null,
                itens: [TEMPLATE],
              }),
            ),
          },
        },
      ],
    });
    entrarComo('ADMIN');
    fixture = TestBed.createComponent(FollowUpSdr);
    raiz = fixture.nativeElement;
    fixture.detectChanges();
    await esperar();
  });
  afterEach(() => TestBed.resetTestingModule());

  it('carrega as três tentativas, o aviso do modo sugestão e só o canal oficial ligado', () => {
    expect(raiz.querySelectorAll('[data-tentativa]')).toHaveLength(3);
    const t = texto(raiz);
    expect(t).toContain('No modo sugestão, quem cuida da conversa decide');
    expect(t).toContain('No Instagram e no Messenger');
    expect(raiz.querySelectorAll('[data-teste=template-canal]')).toHaveLength(1);
    expect(texto(raiz.querySelector('[data-teste=template-canal]'))).toContain('Oficial BRL');
    expect(botao('Salvar').disabled).toBe(true);
  });

  it('liga, edita e salva com o corpo do contrato', async () => {
    const liga = raiz.querySelector<HTMLInputElement>('input[type=checkbox], [role=switch]');
    liga?.click();
    await esperar();
    expect(botao('Salvar').disabled).toBe(false);
    botao('Salvar').click();
    await esperar();
    const corpo = api['salvarGeral'].mock.calls[0][0] as { followUp: ConfiguracaoFollowUp };
    expect(corpo.followUp.ativo).toBe(true);
    expect(corpo.followUp.tentativas).toHaveLength(3);
    expect(corpo.followUp.aoTerminar).toEqual({ esperaMinutos: 1440, acao: 'ENCERRAR' });
    expect(botao('Salvar').disabled).toBe(true);
  });

  it('acrescenta, sobe e remove tentativas respeitando 1 a 5', async () => {
    botao('Acrescentar tentativa').click();
    botao('Acrescentar tentativa').click();
    await esperar();
    expect(raiz.querySelectorAll('[data-tentativa]')).toHaveLength(5);
    expect(botao('Acrescentar tentativa').disabled).toBe(true);
    (raiz.querySelector('[aria-label="Subir a tentativa 2"]') as HTMLButtonElement).click();
    await esperar();
    expect(raiz.querySelector('[aria-label="Subir a tentativa 1"]')?.hasAttribute('disabled')).toBe(
      true,
    );
    (raiz.querySelector('[aria-label="Remover a tentativa 5"]') as HTMLButtonElement).click();
    await esperar();
    expect(raiz.querySelectorAll('[data-tentativa]')).toHaveLength(4);
  });

  it('instrução vazia bloqueia o salvamento e mostra o erro no campo', async () => {
    botao('Acrescentar tentativa').click();
    await esperar();
    botao('Salvar').click();
    await esperar();
    expect(api['salvarGeral']).not.toHaveBeenCalled();
    expect(texto(raiz)).toContain('A instrução precisa ter de 3 a 600 caracteres');
  });

  it('variável desconhecida no texto fixo aparece como erro; os botões inserem variáveis', async () => {
    const terceira = raiz.querySelector('[data-tentativa="2"]')!;
    const area = terceira.querySelector('textarea') as HTMLTextAreaElement;
    await escrever(area, 'Oi {{xpto}}');
    expect(texto(terceira)).toContain('Variável desconhecida: {{xpto}}');
    await escrever(area, 'Oi');
    area.setSelectionRange(2, 2);
    (terceira.querySelector('button.variavel') as HTMLButtonElement).click();
    await esperar();
    expect((terceira.querySelector('textarea') as HTMLTextAreaElement).value).toBe(
      'Oi{{contato.nome}}',
    );
  });

  it('Descartar volta ao salvo', async () => {
    botao('Acrescentar tentativa').click();
    await esperar();
    expect(raiz.querySelectorAll('[data-tentativa]')).toHaveLength(4);
    botao('Descartar').click();
    await esperar();
    expect(raiz.querySelectorAll('[data-tentativa]')).toHaveLength(3);
  });

  it('erro da API cai no campo da tentativa', async () => {
    api['salvarGeral'].mockRejectedValueOnce(
      new ErroApi({
        status: 400,
        codigo: 'dados_invalidos',
        detalhes: {
          campos: [
            { campo: 'followUp.tentativas.1.instrucao', mensagens: ['Instrução em desacordo.'] },
          ],
        },
      }),
    );
    botao('Acrescentar tentativa').click();
    await esperar();
    const quarta = raiz.querySelector('[data-tentativa="3"] textarea') as HTMLTextAreaElement;
    await escrever(quarta, 'Retome a conversa');
    botao('Salvar').click();
    await esperar();
    expect(texto(raiz.querySelector('[data-tentativa="1"]'))).toContain('Instrução em desacordo.');
  });

  it('template do oficial: escolhe, preenche a variável do corpo e salva no canal', async () => {
    const canal = raiz.querySelector('[data-teste=template-canal]')!;
    const select = canal.querySelector('select') as HTMLSelectElement;
    const opcao = Array.from(select.options).find((o) => texto(o).startsWith('retomada'))!;
    select.value = opcao.value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
    await esperar();
    const salvar = Array.from(canal.querySelectorAll('button')).find((b) =>
      texto(b).startsWith('Salvar template'),
    )!;
    expect(salvar.hasAttribute('disabled')).toBe(true);
    expect(texto(canal)).toContain('Preencha o valor desta variável');
    await escrever(canal.querySelector('input') as HTMLInputElement, '{{contato.primeiroNome}}');
    expect(salvar.hasAttribute('disabled')).toBe(false);
    salvar.click();
    await esperar();
    expect(api['definirTemplateFollowUp']).toHaveBeenCalledWith('c2', {
      nome: 'retomada',
      idioma: 'pt_BR',
      variaveis: { corpo: ['{{contato.primeiroNome}}'] },
    });
  });
});
