import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { entrarComo } from '../../../nucleo/sessao/sessao-de-teste';
import { assentar } from '../../atendimento/dados-de-teste';
import { RegrasSdr } from './regras-sdr';

const CONFIG = {
  nomeAssistente: 'Bia',
  tom: 'x',
  apresentacao: 'x',
  mensagemPassagem: 'x',
  modelo: 'm1',
  esforco: 'medio',
  esperaAgrupamentoSegundos: 5,
  maxMensagensPorConversa: 20,
  maxMensagensSemAvanco: 5,
  maxTokensPorConversa: 1000,
  orcamentoMensalTokens: null,
  notaMinimaQualificado: 70,
  faixaQuente: 70,
  faixaMorno: 40,
  regrasPassagem: {
    pedidoHumano: true,
    assuntoSensivel: true,
    baixaConfianca: true,
    confiancaMinima: 0.4,
    semAvanco: true,
    reclamacao: true,
  },
  followUp: {
    ativo: false,
    tentativas: [],
    horario: { tipo: 'QUALQUER' },
    aoTerminar: { esperaMinutos: 0, acao: 'MANTER' },
  },
  baseVersao: 1,
  atualizadoEm: '2026-12-01T00:00:00.000Z',
};

describe('Regras do SDR: seção Prospecção (R31.27)', () => {
  let http: HttpTestingController;

  async function abrir(prospeccao?: object) {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    entrarComo('ADMIN');
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(RegrasSdr);
    fixture.detectChanges();
    http.expectOne('/api/v1/sdr/configuracao').flush({
      iaConfigurada: true,
      modelosDisponiveis: [{ id: 'm1', rotulo: 'Modelo 1' }],
      configuracao: { ...CONFIG, ...(prospeccao ? { prospeccao } : {}) },
    });
    http
      .expectOne((r) => r.url.startsWith('/api/v1/sdr/uso'))
      .flush({
        mes: '2026-12',
        tokens: { total: 0 },
        orcamento: null,
        percentual: null,
        turnos: 0,
        conversasAtendidas: 0,
        esgotado: false,
      });
    await assentar();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }
  afterEach(() => http.verify({ ignoreCancelled: true }));

  const campos = (raiz: HTMLElement) => [
    ...raiz.querySelectorAll<HTMLInputElement>('[data-teste="bloco-prospeccao"] input'),
  ];

  it('mostra os valores da API (ou os padrões 60 e 30) e salva dentro de `prospeccao`', async () => {
    const raiz = await abrir({ limiteDiarioPorCanal: 80, intervaloMinimoDias: 15 });
    expect(campos(raiz).map((c) => c.value)).toEqual(['80', '15']);
    expect(raiz.querySelector('[data-teste="bloco-prospeccao"]')?.textContent).toContain(
      'Limite diário por canal',
    );

    campos(raiz)[0].value = '100';
    campos(raiz)[0].dispatchEvent(new Event('input'));
    raiz.querySelector('form')!.dispatchEvent(new Event('submit'));
    const put = http.expectOne((r) => r.method === 'PUT' && r.url === '/api/v1/sdr/configuracao');
    expect(put.request.body.prospeccao).toEqual({
      limiteDiarioPorCanal: 100,
      intervaloMinimoDias: 15,
    });
    put.flush({ ...CONFIG, prospeccao: { limiteDiarioPorCanal: 100, intervaloMinimoDias: 15 } });
    await assentar();
    http
      .match((r) => r.url.startsWith('/api/v1/sdr/uso'))
      .forEach((r) =>
        r.flush({
          mes: '2026-12',
          tokens: { total: 0 },
          orcamento: null,
          percentual: null,
          turnos: 0,
          conversasAtendidas: 0,
          esgotado: false,
        }),
      );
  });

  it('sem os dados na API usa os padrões; valor fora da faixa bloqueia o Salvar', async () => {
    const raiz = await abrir();
    expect(campos(raiz).map((c) => c.value)).toEqual(['60', '30']);
    campos(raiz)[0].value = '900';
    campos(raiz)[0].dispatchEvent(new Event('input'));
    const botao = [...raiz.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Salvar',
    )!;
    TestBed.tick();
    expect(botao.disabled).toBe(true);
  });
});
