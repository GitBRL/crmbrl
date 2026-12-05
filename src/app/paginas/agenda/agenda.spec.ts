import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ConfirmacaoService } from '../../nucleo/confirmacao.service';
import { entrarComo } from '../../nucleo/sessao/sessao-de-teste';
import type { ItemDaAgenda, RespostaDaAgenda } from './agenda.api';
import { Agenda } from './agenda';

const texto = (elemento: Element | null | undefined) =>
  elemento?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

const HOJE = new Date();
const em = (hora: number, minuto = 0, dias = 0) =>
  new Date(HOJE.getFullYear(), HOJE.getMonth(), HOJE.getDate() + dias, hora, minuto).toISOString();

const ANA = { id: 'u-ana', nome: 'Ana Souza', setor: 'COMERCIAL', nomeSetor: 'Comercial' };
const BRUNO = { id: 'u-bruno', nome: 'Bruno Lima', setor: 'COMERCIAL', nomeSetor: 'Comercial' };

function reuniao(
  id: string,
  resp: string,
  ini: [number, number],
  fim: [number, number],
): ItemDaAgenda {
  return {
    id,
    tipo: 'REUNIAO',
    titulo: `Reunião ${id}`,
    status: 'PENDENTE',
    inicioEm: em(...ini),
    fimEm: em(...fim),
    responsavelId: resp,
    contato: { id: 'c1', nome: 'Carlos' },
    negocio: null,
  };
}

function resposta(itens: ItemDaAgenda[], usuarios = [ANA, BRUNO]): RespostaDaAgenda {
  return { usuarios: usuarios.map((u) => ({ ...u, horarioDeTrabalho: null })), itens };
}

/** Deixa as promessas (HTTP, atualização da tela) andarem. */
const esperar = () => new Promise<void>((resolver) => setTimeout(resolver, 0));

describe('Agenda', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<Agenda>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    entrarComo('COMERCIAL');
  });

  afterEach(() => TestBed.resetTestingModule());

  const ehAgenda = (r: { url: string }) => r.url === '/api/v1/atividades/agenda';
  const ehResponsaveis = (r: { url: string }) => r.url === '/api/v1/usuarios';

  async function abrir(
    dados: RespostaDaAgenda,
    visao: 'dia' | 'semana' | 'lista' = 'dia',
  ): Promise<TestRequest> {
    fixture = TestBed.createComponent(Agenda);
    fixture.componentInstance.visao.set(visao);
    fixture.detectChanges();
    await esperar();
    http.expectOne(ehResponsaveis).flush({
      itens: [
        { ...ANA, rotuloPapel: 'Membro' },
        { ...BRUNO, rotuloPapel: 'Membro' },
      ],
      total: 2,
      pagina: 1,
      porPagina: 100,
    });
    const pedido = http.expectOne(ehAgenda);
    pedido.flush(dados);
    await esperar();
    fixture.detectChanges();
    return pedido;
  }

  const raiz = () => fixture.nativeElement as HTMLElement;

  it('visão Dia: uma coluna por pessoa e blocos posicionados', async () => {
    await abrir(
      resposta([reuniao('a', ANA.id, [9, 0], [10, 0]), reuniao('b', BRUNO.id, [14, 0], [15, 30])]),
    );
    const colunas = raiz().querySelectorAll('.coluna');
    expect(colunas).toHaveLength(2);
    const titulos = [...raiz().querySelectorAll('.grade__titulo strong')].map(texto);
    expect(titulos).toEqual(['Ana Souza', 'Bruno Lima']);
    const blocoAna = colunas[0].querySelector<HTMLElement>('.bloco')!;
    expect(parseFloat(blocoAna.style.top)).toBeCloseTo((9 / 24) * 100);
    expect(parseFloat(blocoAna.style.height)).toBeCloseTo((1 / 24) * 100);
    expect(colunas[1].querySelectorAll('.bloco')).toHaveLength(1);
    expect(blocoAna.getAttribute('aria-label')).toContain('Reunião: Reunião a');
    expect(blocoAna.getAttribute('aria-label')).toContain('responsável Ana Souza');
  });

  it('reuniões sobrepostas da mesma pessoa ficam lado a lado', async () => {
    await abrir(
      resposta(
        [reuniao('a', ANA.id, [9, 0], [11, 0]), reuniao('b', ANA.id, [10, 0], [12, 0])],
        [ANA],
      ),
    );
    const blocos = [...raiz().querySelectorAll<HTMLElement>('.bloco')];
    expect(blocos).toHaveLength(2);
    expect(blocos.map((b) => parseFloat(b.style.width))).toEqual([50, 50]);
    expect(new Set(blocos.map((b) => parseFloat(b.style.left)))).toEqual(new Set([0, 50]));
  });

  it('visão Semana: sete colunas e legenda com várias pessoas', async () => {
    await abrir(
      resposta([reuniao('a', ANA.id, [9, 0], [10, 0]), reuniao('b', BRUNO.id, [9, 0], [10, 0])]),
      'semana',
    );
    expect(raiz().querySelectorAll('.coluna')).toHaveLength(7);
    expect(raiz().querySelectorAll('.legenda__item')).toHaveLength(2);
    expect(raiz().querySelectorAll('.bloco')).toHaveLength(2);
  });

  describe('horários ocupados no Google (G11)', () => {
    const ocupado = (
      usuarioId: string,
      ini: [number, number],
      fim: [number, number],
      titulo?: string,
    ) => ({ usuarioId, inicioEm: em(...ini), fimEm: em(...fim), titulo });

    it('visão Dia: faixa listrada só na coluna da pessoa, sem título para os outros', async () => {
      await abrir({
        ...resposta([reuniao('a', ANA.id, [9, 0], [10, 0])]),
        ocupados: [
          ocupado(ANA.id, [13, 0], [14, 0]),
          ocupado(BRUNO.id, [15, 0], [16, 0], 'Dentista'),
        ],
      });
      const colunas = raiz().querySelectorAll('.coluna');
      const faixaAna = colunas[0].querySelectorAll<HTMLElement>('[data-teste="ocupado-google"]');
      expect(faixaAna).toHaveLength(1);
      expect(parseFloat(faixaAna[0].style.top)).toBeCloseTo((13 / 24) * 100);
      expect(parseFloat(faixaAna[0].style.height)).toBeCloseTo((1 / 24) * 100);
      expect(texto(faixaAna[0])).toBe('Ocupado (Google)');
      expect(faixaAna[0].title).toBe('Ocupado (Google)');
      const faixaBruno = colunas[1].querySelector('[data-teste="ocupado-google"]')!;
      expect(texto(faixaBruno)).toBe('Dentista');
    });

    it('sem compromissos e só com ocupados, ainda mostra a grade', async () => {
      await abrir({ ...resposta([]), ocupados: [ocupado(ANA.id, [13, 0], [14, 0])] });
      expect(raiz().querySelector('.grade')).not.toBeNull();
      expect(raiz().querySelector('.dica-vazia')).toBeNull();
    });

    it('a API pode mandar o bloco OCUPADO_GOOGLE dentro de itens', async () => {
      const bloco = {
        id: 'g1',
        tipo: 'OCUPADO_GOOGLE',
        usuarioId: ANA.id,
        inicioEm: em(11, 0),
        fimEm: em(12, 0),
      } as unknown as ItemDaAgenda;
      await abrir(resposta([bloco, reuniao('a', ANA.id, [9, 0], [10, 0])]));
      const colunas = raiz().querySelectorAll('.coluna');
      expect(colunas[0].querySelectorAll('.bloco')).toHaveLength(1);
      expect(colunas[0].querySelectorAll('[data-teste="ocupado-google"]')).toHaveLength(1);
    });

    it('visão Lista: linha "Ocupado (Google)" com a pessoa e o horário', async () => {
      await abrir(
        {
          ...resposta([reuniao('a', ANA.id, [9, 0], [10, 0])]),
          ocupados: [ocupado(ANA.id, [13, 0], [14, 0])],
        },
        'lista',
      );
      const linha = raiz().querySelector('[data-teste="lista-ocupados"] li')!;
      expect(texto(linha)).toContain('Ocupado (Google)');
      expect(texto(linha)).toContain('Ana Souza');
      expect(texto(linha)).toContain('13:00 às 14:00');
    });

    it('Google indisponível: aviso discreto e a agenda continua', async () => {
      await abrir({
        ...resposta([reuniao('a', ANA.id, [9, 0], [10, 0])]),
        googleIndisponivel: true,
      });
      expect(texto(raiz().querySelector('[data-teste="google-indisponivel"]'))).toContain(
        'Não conseguimos consultar o Google',
      );
      expect(raiz().querySelectorAll('.bloco')).toHaveLength(1);
    });
  });

  it('visão Lista mostra os compromissos em texto e abre o detalhe', async () => {
    await abrir(resposta([reuniao('a', ANA.id, [9, 0], [10, 0])]), 'lista');
    expect(raiz().querySelector('.grade')).toBeNull();
    const linha = raiz().querySelector<HTMLButtonElement>('.linha')!;
    expect(texto(linha)).toContain('Reunião a');
    linha.click();
    fixture.detectChanges();
    http.expectOne((r) => r.method === 'GET' && r.url === '/api/v1/atividades/a').flush({});
  });

  it('filtros viram parâmetros do pedido e recarregam', async () => {
    await abrir(resposta([]));
    const pilulas = [
      ...raiz()
        .querySelectorAll<HTMLButtonElement>('.filtros app-filtros-pilula')[0]
        .querySelectorAll('button'),
    ];
    pilulas.find((b) => texto(b).includes('Reunião'))!.click();
    fixture.detectChanges();
    await esperar();
    const novo = http.expectOne(ehAgenda);
    expect(novo.request.params.getAll('tipos')).toEqual(['REUNIAO']);
    novo.flush(resposta([]));
  });

  it('clicar num horário vazio abre a criação com reunião, responsável e horário', async () => {
    await abrir(resposta([]));
    const coluna = raiz().querySelectorAll<HTMLElement>('.coluna')[1];
    coluna.getBoundingClientRect = () => ({
      top: 0,
      height: 2400,
      left: 0,
      right: 100,
      bottom: 2400,
      width: 100,
      x: 0,
      y: 0,
      toJSON: () => '',
    });
    const clique = (tipo: string, y: number) =>
      coluna.dispatchEvent(new MouseEvent(tipo, { clientY: y, button: 0, bubbles: true }));
    clique('pointerdown', 1000); // 10:00
    clique('pointerup', 1000);
    fixture.detectChanges();
    await esperar();
    fixture.detectChanges();
    expect(texto(raiz().querySelector('.criacao__responsavel'))).toBe('Responsável: Bruno Lima');
    const dialogo = raiz().querySelector('app-criacao-rapida')!;
    expect(texto(dialogo)).toContain('Reunião');
    const campos = [
      ...dialogo.querySelectorAll<HTMLInputElement>(
        'input[type="datetime-local"], input[type="time"]',
      ),
    ];
    expect(campos[1].value).toBe('11:00');
    expect(campos[0].value).toMatch(/T10:00$/);
  });

  it('avisa do conflito antes de criar e só cria na segunda confirmação', async () => {
    await abrir(resposta([]));
    const coluna = raiz().querySelectorAll<HTMLElement>('.coluna')[0];
    coluna.getBoundingClientRect = () => ({
      top: 0,
      height: 2400,
      left: 0,
      right: 100,
      bottom: 2400,
      width: 100,
      x: 0,
      y: 0,
      toJSON: () => '',
    });
    coluna.dispatchEvent(
      new MouseEvent('pointerdown', { clientY: 1000, button: 0, bubbles: true }),
    );
    coluna.dispatchEvent(new MouseEvent('pointerup', { clientY: 1000, button: 0, bubbles: true }));
    fixture.detectChanges();
    await esperar();
    fixture.detectChanges();
    const titulo = raiz().querySelector<HTMLInputElement>(
      'app-criacao-rapida input[type="text"], app-criacao-rapida input:not([type])',
    )!;
    titulo.value = 'Alinhamento';
    titulo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    raiz()
      .querySelector<HTMLFormElement>('app-criacao-rapida form')!
      .dispatchEvent(new Event('submit'));
    await esperar();
    const checagem = http.expectOne((r) => r.url === '/api/v1/atividades/conflitos');
    expect(checagem.request.params.get('responsavelId')).toBe(ANA.id);
    checagem.flush({
      conflitos: [{ id: 'x', titulo: 'Reunião antiga', inicioEm: em(10), fimEm: em(11) }],
    });
    await esperar();
    fixture.detectChanges();
    expect(texto(raiz().querySelector('.criacao__conflito'))).toContain('Reunião antiga');
    http.expectNone((r) => r.method === 'POST' && r.url === '/api/v1/atividades');
    raiz()
      .querySelector<HTMLFormElement>('app-criacao-rapida form')!
      .dispatchEvent(new Event('submit'));
    await esperar();
    const criar = http.expectOne((r) => r.method === 'POST' && r.url === '/api/v1/atividades');
    expect(criar.request.body.tipo).toBe('REUNIAO');
    expect(criar.request.body.responsavelId).toBe(ANA.id);
    criar.flush({ id: 'n', titulo: 'Alinhamento', conflitos: [] });
    await esperar();
    http.expectOne(ehAgenda).flush(resposta([]));
  });

  it('mover uma reunião com conflito pede confirmação; confirmada, grava o novo horário', async () => {
    await abrir(resposta([reuniao('a', ANA.id, [9, 0], [10, 0])], [ANA]));
    const confirmacao = TestBed.inject(ConfirmacaoService);
    const espiao = vi.spyOn(confirmacao, 'confirmar').mockResolvedValue(true);
    const item = resposta([reuniao('a', ANA.id, [9, 0], [10, 0])]).itens[0];
    const mover = fixture.componentInstance.moverItem(item, new Date(), 15 * 60, 60);
    await esperar();
    const checagem = http.expectOne((r) => r.url === '/api/v1/atividades/conflitos');
    expect(checagem.request.params.get('ignorarId')).toBe('a');
    checagem.flush({ conflitos: [{ id: 'z', titulo: 'Outra', inicioEm: em(15), fimEm: em(16) }] });
    await esperar();
    expect(espiao).toHaveBeenCalledOnce();
    const patch = http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/atividades/a');
    expect(new Date(patch.request.body.inicioEm).getHours()).toBe(15);
    patch.flush({ id: 'a' });
    await esperar();
    http.expectOne(ehAgenda).flush(resposta([]));
    await mover;
  });

  it('mover uma tarefa muda só o vencimento, sem checar conflito', async () => {
    const tarefa: ItemDaAgenda = { ...reuniao('t', ANA.id, [9, 0], [9, 30]), tipo: 'TAREFA' };
    await abrir(resposta([tarefa], [ANA]));
    const mover = fixture.componentInstance.moverItem(tarefa, new Date(), 11 * 60, 30);
    await esperar();
    const patch = http.expectOne((r) => r.method === 'PATCH' && r.url === '/api/v1/atividades/t');
    expect(Object.keys(patch.request.body)).toEqual(['venceEm']);
    patch.flush({ id: 't' });
    await esperar();
    http.expectOne(ehAgenda).flush(resposta([]));
    await mover;
  });

  it('mostra o erro com "Tentar de novo"', async () => {
    fixture = TestBed.createComponent(Agenda);
    fixture.detectChanges();
    http.expectOne(ehResponsaveis).flush({ itens: [], total: 0, pagina: 1, porPagina: 100 });
    http.expectOne(ehAgenda).flush({ mensagem: 'falhou' }, { status: 500, statusText: 'Erro' });
    await esperar();
    fixture.detectChanges();
    expect(texto(raiz())).toContain('Não conseguimos carregar a agenda');
  });

  it('com mais de 3 sobrepostos mostra "+N" e abre a lista do horário', async () => {
    const itens = Array.from({ length: 6 }, (_, i) => reuniao(`m${i}`, ANA.id, [10, 0], [11, 0]));
    await abrir(resposta(itens, [ANA]));
    expect(raiz().querySelectorAll('.bloco:not(.bloco--mais)')).toHaveLength(2);
    const mais = raiz().querySelector<HTMLButtonElement>('.bloco--mais')!;
    expect(texto(mais)).toBe('+4');
    expect(parseFloat(mais.style.left) + parseFloat(mais.style.width)).toBeLessThanOrEqual(100.01);
    mais.click();
    fixture.detectChanges();
    expect(raiz().querySelectorAll('dialog .linha')).toHaveLength(4);
  });
});
