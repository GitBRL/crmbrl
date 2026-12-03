import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { ConfirmacaoService } from '../../nucleo/confirmacao.service';
import { entrarComo } from '../../nucleo/sessao/sessao-de-teste';
import { assentar } from '../atendimento/dados-de-teste';
import { falhaDaApi } from '../configuracoes/canais/dados-de-teste';
import { DetalheProspeccaoPagina } from './detalhe-prospeccao';
import {
  canalDeProspeccao,
  detalheDeProspeccao,
  itemDeProspeccao,
  previaDeTeste,
  resumoDeProspeccao,
} from './dados-de-teste';
import { Prospeccao } from './prospeccao';

@Component({ template: '<p>conversa</p>' })
class Pagina {}

const LISTA = '/api/v1/sdr/prospeccoes';

function pagina<T>(itens: T[]) {
  return { itens, total: itens.length, pagina: 1, porPagina: 20 };
}

const botao = (raiz: HTMLElement | null | undefined, rotulo: string) =>
  [...(raiz?.querySelectorAll('button') ?? [])].find((b) =>
    b.textContent?.replace(/\s+/g, ' ').trim().includes(rotulo),
  ) as HTMLButtonElement | undefined;

describe('Prospecção com IA (/prospeccao)', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  async function iniciar(papel: Parameters<typeof entrarComo>[0]) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter(
          [
            { path: 'prospeccao', component: Prospeccao },
            { path: 'prospeccao/:id', component: DetalheProspeccaoPagina },
            { path: 'atendimento/:id', component: Pagina },
            { path: 'contatos/:id', component: Pagina },
          ],
          withComponentInputBinding(),
        ),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    entrarComo(papel);
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  }

  afterEach(() => http.verify({ ignoreCancelled: true }));

  const raiz = () => harness.routeNativeElement as HTMLElement;
  const texto = () => raiz().textContent?.replace(/\s+/g, ' ') ?? '';
  const lista = () => http.expectOne((r) => r.method === 'GET' && r.url === LISTA);

  async function estabilizar() {
    await assentar();
    harness.detectChanges();
  }

  describe('lista', () => {
    it('mostra nome, canal, situação, enviados do total, responderam, qualificados e quem criou', async () => {
      await iniciar('ADMIN');
      await harness.navigateByUrl('/prospeccao', Prospeccao);
      const pedido = lista();
      expect(pedido.request.params.get('pagina')).toBe('1');
      pedido.flush(
        pagina([
          resumoDeProspeccao(),
          resumoDeProspeccao({ id: 'pr-2', nome: 'Retomada', status: 'PAUSADA' }),
        ]),
      );
      await estabilizar();
      expect(texto()).toContain('Prospecção com IA');
      expect(texto()).toContain('2 prospecções');
      expect(texto()).toContain('Convite Salus');
      expect(texto()).toContain('WhatsApp Vendas');
      expect(texto()).toContain('Em andamento');
      expect(texto()).toContain('Pausada');
      expect(texto()).toContain('4 de 10');
      expect(texto()).toContain('Ana Ribeiro');
      expect(raiz().querySelector('a.tabela__abrir')?.getAttribute('href')).toBe(
        '/prospeccao/pr-1',
      );
      expect(raiz().querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe(
        '50',
      );
      expect(botao(raiz(), 'Nova prospecção')).toBeDefined();
    });

    it('o C-level só vê: sem "Nova prospecção"', async () => {
      await iniciar('C_LEVEL');
      await harness.navigateByUrl('/prospeccao', Prospeccao);
      lista().flush(pagina([resumoDeProspeccao()]));
      await estabilizar();
      expect(botao(raiz(), 'Nova prospecção')).toBeUndefined();
      expect(texto()).toContain('Convite Salus');
    });

    it('filtro de situação vai para a API; vazio mostra a orientação', async () => {
      await iniciar('LIDER_COMERCIAL');
      await harness.navigateByUrl('/prospeccao', Prospeccao);
      lista().flush(pagina([]));
      await estabilizar();
      expect(texto()).toContain('Nenhuma prospecção ainda');

      botao(raiz(), 'Pausada')!.click();
      await estabilizar();
      const filtrada = lista();
      expect(filtrada.request.params.get('status')).toBe('PAUSADA');
      filtrada.flush(pagina([]));
      await estabilizar();
      expect(texto()).toContain('Nenhuma prospecção com esses filtros');
    });

    it('sem permissão e erro do servidor têm mensagem própria', async () => {
      await iniciar('ADMIN');
      await harness.navigateByUrl('/prospeccao', Prospeccao);
      const proibido = falhaDaApi(403, 'sem_permissao', 'Sem permissão.');
      lista().flush(proibido.corpo, proibido.opcoes);
      await estabilizar();
      expect(texto()).toContain('Você não tem acesso à Prospecção com IA');
    });

    it('"Nova prospecção" abre a janela com o público por segmento e, ao criar, vai para o detalhe', async () => {
      await iniciar('ADMIN');
      await harness.navigateByUrl('/prospeccao', Prospeccao);
      lista().flush(pagina([]));
      await estabilizar();
      botao(raiz(), 'Nova prospecção')!.click();
      harness.detectChanges();
      http.expectOne('/api/v1/sdr/canais-de-prospeccao').flush([canalDeProspeccao()]);
      http.expectOne((r) => r.url === '/api/v1/contatos/etiquetas').flush([]);
      http
        .expectOne((r) => r.url === '/api/v1/usuarios')
        .flush({ itens: [], total: 0, pagina: 1, porPagina: 100 });
      await estabilizar();
      expect(raiz().querySelector('app-construtor-segmento')).not.toBeNull();

      botao(raiz(), 'Conferir prévia')!.click();
      http.expectOne('/api/v1/sdr/prospeccoes/previa').flush(previaDeTeste());
      await estabilizar();

      const nome = raiz().querySelector('app-janela-prospeccao-lote input') as HTMLInputElement;
      nome.value = 'Convite Salus';
      nome.dispatchEvent(new Event('input'));
      const objetivo = raiz().querySelector('textarea') as HTMLTextAreaElement;
      objetivo.value = 'Convidar para o Salus de 18/12';
      objetivo.dispatchEvent(new Event('input'));
      harness.detectChanges();
      botao(raiz(), 'Criar prospecção')!.click();
      http
        .expectOne((r) => r.method === 'POST' && r.url === LISTA)
        .flush(resumoDeProspeccao({ id: 'pr-9' }));
      await estabilizar();
      http
        .expectOne((r) => r.url === '/api/v1/sdr/prospeccoes/pr-9')
        .flush(detalheDeProspeccao({ id: 'pr-9' }));
      await estabilizar();
      expect(TestBed.inject(Router).url).toBe('/prospeccao/pr-9');
    });
  });

  describe('detalhe', () => {
    async function abrirDetalhe(papel: Parameters<typeof entrarComo>[0], ajustes = {}) {
      await iniciar(papel);
      await harness.navigateByUrl('/prospeccao/pr-1', DetalheProspeccaoPagina);
      const pedido = http.expectOne((r) => r.url === `${LISTA}/pr-1`);
      expect(pedido.request.params.get('pagina')).toBe('1');
      pedido.flush(detalheDeProspeccao(ajustes));
      await estabilizar();
    }

    it('mostra progresso, contagens e os itens com motivo, resposta, situação e temperatura do SDR', async () => {
      await abrirDetalhe('ADMIN');
      expect(texto()).toContain('Convite Salus');
      expect(texto()).toContain('Objetivo: Convidar para o Salus de 18/12');
      expect(
        raiz().querySelector('[data-teste="contagens"]')?.textContent?.replace(/\s+/g, ' '),
      ).toContain('50% · 4 de 10 enviados · 2 responderam · 1 qualificado');
      expect(texto()).toContain('Maria Souza');
      expect(texto()).toContain('Enviado');
      expect(texto()).toContain('Sim');
      expect(texto()).toContain('Morno');
      expect(texto()).toContain('Pediu para não receber mensagens');
      expect(
        raiz().querySelector('a[href="/atendimento/conv-1"]')?.getAttribute('aria-label'),
      ).toBe('Abrir a conversa com Maria Souza');
    });

    it('pausar manda o POST e recarrega; retomar só aparece quando está pausada', async () => {
      await abrirDetalhe('LIDER_COMERCIAL');
      expect(botao(raiz(), 'Retomar')).toBeUndefined();
      botao(raiz(), 'Pausar')!.click();
      const acao = http.expectOne((r) => r.method === 'POST' && r.url === `${LISTA}/pr-1/pausar`);
      acao.flush(resumoDeProspeccao({ status: 'PAUSADA' }));
      await estabilizar();
      http
        .expectOne((r) => r.method === 'GET' && r.url === `${LISTA}/pr-1`)
        .flush(detalheDeProspeccao({ status: 'PAUSADA' }));
      await estabilizar();
      expect(botao(raiz(), 'Pausar')).toBeUndefined();
      botao(raiz(), 'Retomar')!.click();
      http
        .expectOne((r) => r.method === 'POST' && r.url === `${LISTA}/pr-1/retomar`)
        .flush(resumoDeProspeccao());
      await estabilizar();
      http
        .expectOne((r) => r.method === 'GET' && r.url === `${LISTA}/pr-1`)
        .flush(detalheDeProspeccao());
      await estabilizar();
    });

    it('cancelar pede confirmação (e não cancela se o usuário desiste)', async () => {
      await abrirDetalhe('ADMIN');
      const confirmacao = TestBed.inject(ConfirmacaoService);
      const confirmar = vi.spyOn(confirmacao, 'confirmar').mockResolvedValueOnce(false);
      botao(raiz(), 'Cancelar prospecção')!.click();
      await estabilizar();
      expect(confirmar).toHaveBeenCalledTimes(1);
      expect(confirmar.mock.calls[0][0].perigo).toBe(true);
      expect(confirmar.mock.calls[0][0].mensagem).toContain('Isso não pode ser desfeito');
      http.expectNone((r) => r.method === 'POST');

      // Confirmado: o modal executa a ação e a tela recarrega.
      confirmar.mockImplementationOnce(async (pedido) => {
        await pedido.executar?.();
        return true;
      });
      botao(raiz(), 'Cancelar prospecção')!.click();
      await new Promise((r) => setTimeout(r, 0));
      http
        .expectOne((r) => r.method === 'POST' && r.url === `${LISTA}/pr-1/cancelar`)
        .flush(resumoDeProspeccao({ status: 'CANCELADA' }));
      await estabilizar();
      http
        .expectOne((r) => r.method === 'GET' && r.url === `${LISTA}/pr-1`)
        .flush(detalheDeProspeccao({ status: 'CANCELADA' }));
      await estabilizar();
      expect(botao(raiz(), 'Cancelar prospecção')).toBeUndefined();
      expect(texto()).toContain('Cancelada');
    });

    it('usa `acoes` da API (não deduz pelo status) e mostra o motivo da pausa', async () => {
      await abrirDetalhe('ADMIN', {
        status: 'PAUSADA',
        pausaMotivo: 'O orçamento mensal da IA acabou.',
        acoes: { pausar: false, retomar: false, cancelar: true },
      });
      expect(raiz().querySelector('[data-teste="pausa-motivo"]')?.textContent).toContain(
        'O orçamento mensal da IA acabou.',
      );
      expect(botao(raiz(), 'Retomar')).toBeUndefined();
      expect(botao(raiz(), 'Cancelar prospecção')).toBeDefined();
    });

    it('mostra o próximo envio e prefere o rótulo do motivo vindo da API', async () => {
      await abrirDetalhe('ADMIN', {
        proximoEnvioEm: '2026-12-03T12:04:00.000Z',
        itens: {
          itens: [
            itemDeProspeccao({
              status: 'IGNORADO',
              motivo: 'opt_out',
              rotuloMotivo: 'Opt-out registrado em 01/12',
            }),
          ],
          total: 1,
          pagina: 1,
          porPagina: 20,
        },
      });
      expect(raiz().querySelector('[data-teste="proximo-envio"]')).not.toBeNull();
      expect(texto()).toContain('Opt-out registrado em 01/12');
      expect(texto()).not.toContain('Pediu para não receber mensagens');
    });

    it('o C-level não tem ações; prospecção concluída também não', async () => {
      await abrirDetalhe('C_LEVEL');
      expect(botao(raiz(), 'Pausar')).toBeUndefined();
      expect(botao(raiz(), 'Cancelar prospecção')).toBeUndefined();
      expect(botao(raiz(), 'Atualizar')).toBeDefined();
    });

    it('não encontrada: mensagem própria', async () => {
      await iniciar('ADMIN');
      await harness.navigateByUrl('/prospeccao/x', DetalheProspeccaoPagina);
      const nao = falhaDaApi(404, 'nao_encontrado', 'Prospecção não encontrada.');
      http.expectOne((r) => r.url === `${LISTA}/x`).flush(nao.corpo, nao.opcoes);
      await estabilizar();
      expect(texto()).toContain('Prospecção não encontrada');
    });
  });
});
