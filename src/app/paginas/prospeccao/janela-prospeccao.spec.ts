import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { entrarComo } from '../../nucleo/sessao/sessao-de-teste';
import { assentar } from '../atendimento/dados-de-teste';
import { falhaDaApi, templateDoCanal } from '../configuracoes/canais/dados-de-teste';
import { BotaoProspectar } from './botao-prospectar';
import {
  canalDeProspeccao,
  itemDeProspeccao,
  previaDeTeste,
  resumoDeProspeccao,
} from './dados-de-teste';
import { JanelaProspeccaoContato } from './janela-prospeccao-contato';
import { JanelaProspeccaoLote } from './janela-prospeccao-lote';

const CANAIS = '/api/v1/sdr/canais-de-prospeccao';
const PREVIA = '/api/v1/sdr/prospeccoes/previa';
const CONTATO_URL = '/api/v1/sdr/prospeccoes/contato';
const CRIAR = '/api/v1/sdr/prospeccoes';
const CONTATO = { id: 'ct-1', nome: 'Maria Souza', telefone: '5511999990001' };
const OBJETIVO = 'Convidar para o Salus de 18/12';

function ajustar(papel: Parameters<typeof entrarComo>[0] = 'ADMIN') {
  TestBed.configureTestingModule({
    providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
  });
  entrarComo(papel);
  return TestBed.inject(HttpTestingController);
}

function digitar(raiz: HTMLElement, seletor: string, texto: string, i = 0) {
  const campo = raiz.querySelectorAll(seletor)[i] as HTMLInputElement | HTMLTextAreaElement;
  campo.value = texto;
  campo.dispatchEvent(new Event('input'));
}

const botao = (raiz: HTMLElement, rotulo: string) =>
  [...raiz.querySelectorAll('button')].find((b) =>
    b.textContent?.replace(/\s+/g, ' ').trim().includes(rotulo),
  ) as HTMLButtonElement | undefined;

describe('Prospectar um contato (janela individual)', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<JanelaProspeccaoContato>;

  beforeEach(() => {
    http = ajustar();
  });
  afterEach(() => http.verify());

  async function abrir(
    canais = [canalDeProspeccao()],
    previa = previaDeTeste({ total: 1, elegiveis: 1, ignorados: [] }),
  ) {
    fixture = TestBed.createComponent(JanelaProspeccaoContato);
    fixture.componentRef.setInput('contato', CONTATO);
    fixture.detectChanges();
    http.expectOne(CANAIS).flush(canais);
    await assentar();
    fixture.detectChanges();
    if (canais.length === 1) {
      const p = http.expectOne(PREVIA);
      expect(p.request.body).toEqual({ canalId: canais[0].id, contatoIds: ['ct-1'] });
      p.flush(previa);
      await assentar();
      fixture.detectChanges();
    }
    return fixture.nativeElement as HTMLElement;
  }

  it('WhatsApp comum: objetivo obrigatório, 3 sugestões clicáveis e envio com a resposta "A IA enviou"', async () => {
    const raiz = await abrir();
    expect(raiz.textContent).toContain('restam 42 hoje');
    expect(raiz.textContent).toContain('Este contato pode ser prospectado.');
    expect(raiz.querySelectorAll('[aria-label="Sugestões de objetivo"] button').length).toBe(3);

    botao(raiz, 'Prospectar agora')!.click();
    fixture.detectChanges();
    http.expectNone(CONTATO_URL);
    expect(raiz.textContent).toContain('Escreva o objetivo da prospecção.');

    (
      raiz.querySelector('[aria-label="Sugestões de objetivo"] button') as HTMLButtonElement
    ).click();
    fixture.detectChanges();
    expect((raiz.querySelector('textarea') as HTMLTextAreaElement).value).toContain('Convidar');

    digitar(raiz, 'textarea', OBJETIVO);
    fixture.detectChanges();
    botao(raiz, 'Prospectar agora')!.click();
    const pedido = http.expectOne(CONTATO_URL);
    expect(pedido.request.body).toEqual({
      contatoId: 'ct-1',
      canalId: 'canal-1',
      objetivo: OBJETIVO,
    });
    pedido.flush({ item: itemDeProspeccao({ respondeu: false }), previstoPara: null });
    await assentar();
    fixture.detectChanges();
    expect(raiz.textContent).toContain('A IA enviou a mensagem.');
    expect(raiz.querySelector('a[href="/atendimento/conv-1"]')).not.toBeNull();
  });

  it('fora do horário: mostra o aviso pronto da API (item com previstoPara na raiz)', async () => {
    const raiz = await abrir();
    digitar(raiz, 'textarea', OBJETIVO);
    fixture.detectChanges();
    botao(raiz, 'Prospectar agora')!.click();
    const quando = new Date(Date.now() + 2 * 3600_000).toISOString();
    http.expectOne(CONTATO_URL).flush({
      ...itemDeProspeccao({ status: 'PENDENTE', conversaId: null, enviadoEm: null }),
      previstoPara: quando,
      enviada: false,
      aviso: 'A IA vai enviar às 09:04 de 03/12 (fora do horário de envio).',
    });
    await assentar();
    fixture.detectChanges();
    expect(raiz.textContent).toContain(
      'A IA vai enviar às 09:04 de 03/12 (fora do horário de envio).',
    );
    expect(raiz.querySelector('a[href^="/atendimento/"]')).toBeNull();
  });

  it('contato que não pode: mostra o motivo em português e desabilita o botão', async () => {
    const raiz = await abrir(
      [canalDeProspeccao()],
      previaDeTeste({
        total: 1,
        elegiveis: 0,
        ignorados: [{ motivo: 'negocio_aberto', rotulo: 'Negócio aberto no Comercial', total: 1 }],
      }),
    );
    expect(raiz.querySelector('[data-teste="contato-inelegivel"]')?.textContent).toContain(
      'Negócio aberto no Comercial',
    );
    expect(botao(raiz, 'Prospectar agora')!.disabled).toBe(true);
  });

  it('WhatsApp oficial: escolhe o template, preenche as variáveis e manda nome, idioma e variáveis', async () => {
    fixture = TestBed.createComponent(JanelaProspeccaoContato);
    fixture.componentRef.setInput('contato', CONTATO);
    fixture.detectChanges();
    http.expectOne(CANAIS).flush([canalDeProspeccao({ id: 'of-1', tipo: 'WHATSAPP_OFICIAL' })]);
    await assentar();
    fixture.detectChanges();
    http.expectOne(PREVIA).flush(previaDeTeste({ total: 1, elegiveis: 1, ignorados: [] }));
    http.expectOne('/api/v1/sdr/canais-de-prospeccao/of-1/templates').flush({
      suportado: true,
      janelaAberta: false,
      janelaAte: null,
      aviso: null,
      sincronizadoEm: null,
      itens: [
        templateDoCanal({ corpo: { texto: 'Olá {{1}}, vamos conversar?', variaveis: ['1'] } }),
        templateDoCanal({ id: 't-2', nome: 'reprovado', usavel: false }),
      ],
    });
    await assentar();
    fixture.detectChanges();
    const raiz = fixture.nativeElement as HTMLElement;
    digitar(raiz, 'textarea', OBJETIVO);
    fixture.detectChanges();

    botao(raiz, 'Prospectar agora')!.click();
    fixture.detectChanges();
    http.expectNone(CONTATO_URL);
    expect(raiz.textContent).toContain('Escolha o template.');

    const seletor = raiz.querySelector(
      '[data-teste="template-prospeccao"] select',
    ) as HTMLSelectElement;
    const opcoes = [...seletor.options].map((o) => o.textContent?.trim());
    expect(opcoes.some((o) => o?.includes('pedido_atualizacao (pt_BR)'))).toBe(true);
    expect(opcoes.some((o) => o?.includes('reprovado'))).toBe(false);
    seletor.value = [...seletor.options].find((o) =>
      o.textContent?.includes('pedido_atualizacao'),
    )!.value;
    seletor.dispatchEvent(new Event('change'));
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Olá {{1}}, vamos conversar?');
    botao(raiz, 'Prospectar agora')!.click();
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Preencha esta variável.');
    http.expectNone(CONTATO_URL);

    const campoVariavel = raiz.querySelector(
      '[data-teste="template-prospeccao"] input[type="text"], [data-teste="template-prospeccao"] input:not([type])',
    ) as HTMLInputElement;
    campoVariavel.value = '{{contato.primeiroNome}}';
    campoVariavel.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    botao(raiz, 'Prospectar agora')!.click();
    const pedido = http.expectOne(CONTATO_URL);
    expect(pedido.request.body).toEqual({
      contatoId: 'ct-1',
      canalId: 'of-1',
      objetivo: OBJETIVO,
      template: {
        nome: 'pedido_atualizacao',
        idioma: 'pt_BR',
        variaveis: { corpo: ['{{contato.primeiroNome}}'] },
      },
    });
    pedido.flush({ item: itemDeProspeccao(), previstoPara: null });
    await assentar();
  });

  it('sem `aviso` da API, o front monta a frase; sem `rotulo`, usa o rótulo próprio', async () => {
    const raiz = await abrir(
      [canalDeProspeccao()],
      previaDeTeste({ total: 1, elegiveis: 0, ignorados: [{ motivo: 'cliente', total: 1 }] }),
    );
    expect(raiz.textContent).toContain('Já é cliente');
  });

  it('erro 422 da API aparece na janela, sem perder o que foi digitado', async () => {
    const raiz = await abrir();
    digitar(raiz, 'textarea', OBJETIVO);
    fixture.detectChanges();
    botao(raiz, 'Prospectar agora')!.click();
    const falha = falhaDaApi(
      422,
      'regra_de_negocio',
      'O SDR deste canal não está em modo automático.',
    );
    http.expectOne(CONTATO_URL).flush(falha.corpo, falha.opcoes);
    await assentar();
    fixture.detectChanges();
    expect(raiz.querySelector('[role="alert"]')?.textContent).toContain('modo automático');
    expect((raiz.querySelector('textarea') as HTMLTextAreaElement).value).toBe(OBJETIVO);
  });

  it('sem canal que sirva: estado vazio e sem botão de enviar', async () => {
    const raiz = await abrir([]);
    expect(raiz.textContent).toContain('Nenhum canal pode prospectar agora');
    expect(botao(raiz, 'Prospectar agora')).toBeUndefined();
  });
});

describe('Botão "Prospectar com a IA"', () => {
  function montar(papel: Parameters<typeof entrarComo>[0], contato: object) {
    const http = ajustar(papel);
    const fixture = TestBed.createComponent(BotaoProspectar);
    fixture.componentRef.setInput('contato', contato);
    fixture.detectChanges();
    return { http, raiz: fixture.nativeElement as HTMLElement, fixture };
  }

  it('aparece para o Admin e o líder, com telefone', () => {
    expect(montar('ADMIN', CONTATO).raiz.textContent).toContain('Prospectar com a IA');
    TestBed.resetTestingModule();
    expect(montar('LIDER_COMERCIAL', CONTATO).raiz.textContent).toContain('Prospectar com a IA');
  });

  it('some para membro, para o C-level e para contato sem telefone', () => {
    expect(montar('COMERCIAL', CONTATO).raiz.textContent).not.toContain('Prospectar');
    TestBed.resetTestingModule();
    expect(montar('C_LEVEL', CONTATO).raiz.textContent).not.toContain('Prospectar');
    TestBed.resetTestingModule();
    expect(montar('ADMIN', { ...CONTATO, telefone: null }).raiz.textContent).not.toContain(
      'Prospectar',
    );
  });

  it('abre a janela ao clicar e carrega os canais', async () => {
    const { http, raiz, fixture } = montar('ADMIN', CONTATO);
    botao(raiz, 'Prospectar com a IA')!.click();
    fixture.detectChanges();
    http.expectOne(CANAIS).flush([]);
    await assentar();
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Prospectar Maria Souza com a IA');
    http.verify();
  });
});

describe('Prospecção em lote (janela)', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<JanelaProspeccaoLote>;
  const criadas: unknown[] = [];

  beforeEach(() => {
    criadas.length = 0;
    http = ajustar();
  });
  afterEach(() => http.verify({ ignoreCancelled: true }));

  async function abrir(ids: readonly string[] = ['ct-1', 'ct-2', 'ct-3']) {
    fixture = TestBed.createComponent(JanelaProspeccaoLote);
    fixture.componentRef.setInput('contatoIds', ids);
    fixture.componentInstance.criada.subscribe((r) => criadas.push(r));
    fixture.detectChanges();
    http.expectOne(CANAIS).flush([canalDeProspeccao()]);
    await assentar();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('mostra a contagem, valida, confere a prévia e só então cria com os limites', async () => {
    const raiz = await abrir();
    expect(raiz.querySelector('[data-teste="contatos-selecionados"]')?.textContent).toContain(
      '3 contatos escolhidos',
    );
    expect(botao(raiz, 'Criar prospecção')!.disabled).toBe(true);

    // Prévia: ignorados por motivo, estimativa e amostra.
    botao(raiz, 'Conferir prévia')!.click();
    const previa = http.expectOne(PREVIA);
    expect(previa.request.body).toMatchObject({
      canalId: 'canal-1',
      contatoIds: ['ct-1', 'ct-2', 'ct-3'],
      limitePorDia: 40,
      intervaloMinimoSegundos: 120,
      intervaloMaximoSegundos: 300,
    });
    expect(previa.request.body.horarioEnvio.fusoHorario).toBe('America/Sao_Paulo');
    previa.flush(previaDeTeste());
    await assentar();
    fixture.detectChanges();
    const textoPrevia = raiz.querySelector('[data-teste="previa-prospeccao"]')!.textContent!;
    expect(textoPrevia).toContain('7 de 10 contatos podem');
    expect(textoPrevia).toContain('2 · Pediu para não receber mensagens');
    expect(textoPrevia).toContain('1 · Tem negócio aberto');
    expect(textoPrevia).toContain('cerca de 2 h 30 min');
    expect(textoPrevia).toContain('Maria Souza, João Lima');

    // Campos obrigatórios.
    botao(raiz, 'Criar prospecção')!.click();
    fixture.detectChanges();
    http.expectNone(CRIAR);
    expect(raiz.textContent).toContain('Dê um nome à prospecção');
    expect(raiz.textContent).toContain('Escreva o objetivo da prospecção.');

    digitar(raiz, 'input[type="text"], input:not([type])', 'Convite Salus');
    digitar(raiz, 'textarea', OBJETIVO);
    fixture.detectChanges();
    botao(raiz, 'Criar prospecção')!.click();
    const criar = http.expectOne((r) => r.method === 'POST' && r.url === CRIAR);
    expect(criar.request.body).toMatchObject({
      nome: 'Convite Salus',
      canalId: 'canal-1',
      objetivo: OBJETIVO,
      modoAbertura: 'IA',
      contatoIds: ['ct-1', 'ct-2', 'ct-3'],
      limitePorDia: 40,
    });
    expect(criar.request.body.template).toBeUndefined();
    criar.flush(resumoDeProspeccao());
    await assentar();
    expect(criadas.length).toBe(1);
  });

  it('mudar um limite invalida a prévia; limite fora da faixa e intervalo menor que 30 s dão erro no campo', async () => {
    const raiz = await abrir();
    botao(raiz, 'Conferir prévia')!.click();
    http.expectOne(PREVIA).flush(previaDeTeste());
    await assentar();
    fixture.detectChanges();
    expect(botao(raiz, 'Criar prospecção')!.disabled).toBe(false);

    const numeros = '.lote__grade input';
    digitar(raiz, numeros, '900', 0);
    fixture.detectChanges();
    expect(botao(raiz, 'Criar prospecção')!.disabled).toBe(true);
    expect(botao(raiz, 'Conferir prévia')!.disabled).toBe(true);
    digitar(raiz, numeros, '40', 0);
    digitar(raiz, numeros, '10', 1);
    digitar(raiz, numeros, '5', 2);
    fixture.detectChanges();
    const texto = raiz.textContent!.replace(/\s+/g, ' ');
    expect(texto).toContain('Use um valor de 30 a');
  });

  it('prévia sem elegíveis não deixa criar', async () => {
    const raiz = await abrir(['ct-1']);
    botao(raiz, 'Conferir prévia')!.click();
    http.expectOne(PREVIA).flush(
      previaDeTeste({
        total: 1,
        elegiveis: 0,
        ignorados: [{ motivo: 'cliente', total: 1 }],
        estimativaMinutos: null,
      }),
    );
    await assentar();
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Já é cliente');
    expect(botao(raiz, 'Criar prospecção')!.disabled).toBe(true);
  });

  it('segmento: mostra o construtor e manda o segmento no lugar dos ids', async () => {
    fixture = TestBed.createComponent(JanelaProspeccaoLote);
    fixture.componentRef.setInput('porSegmento', true);
    fixture.detectChanges();
    http.expectOne(CANAIS).flush([canalDeProspeccao()]);
    http.expectOne((r) => r.url === '/api/v1/contatos/etiquetas').flush([]);
    http
      .expectOne((r) => r.url.startsWith('/api/v1/usuarios'))
      .flush({ itens: [], total: 0, pagina: 1, porPagina: 20 });
    await assentar();
    fixture.detectChanges();
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('app-construtor-segmento')).not.toBeNull();
    expect(raiz.textContent).toContain('Nova prospecção com a IA');
    botao(raiz, 'Conferir prévia')!.click();
    const previa = http.expectOne(PREVIA);
    expect(previa.request.body.segmento).toBeDefined();
    expect(previa.request.body.contatoIds).toBeUndefined();
    previa.flush(previaDeTeste());
    await assentar();
  });

  it('sem canal que sirva: estado vazio', async () => {
    fixture = TestBed.createComponent(JanelaProspeccaoLote);
    fixture.componentRef.setInput('contatoIds', ['ct-1']);
    fixture.detectChanges();
    http.expectOne(CANAIS).flush([]);
    await assentar();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain(
      'Nenhum canal pode prospectar agora',
    );
  });
});
