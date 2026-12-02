import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { AvisosService } from '../../nucleo/avisos.service';
import type { Papel } from '../../nucleo/papeis';
import { entrarComo, type PapelDeTeste } from '../../nucleo/sessao/sessao-de-teste';
import { contatoDeTeste } from '../contatos/dados-de-teste';
import { DetalheNegocio } from './detalhe-negocio';
import { ETAPAS, FUNIL_ID, funilDeTeste, negocioDeTeste } from './funis-de-teste';
import type { JornadaDoNegocio, Negocio } from './funis.tipos';

const [NOVO, PROPOSTA, GANHO, PERDIDO] = ETAPAS;

async function microtarefas(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

describe('DetalheNegocio', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<DetalheNegocio>;
  let raiz: HTMLElement;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.match(() => true);
  });

  async function abrir(
    negocio: Negocio,
    papel: PapelDeTeste = 'LIDER_COMERCIAL',
    relacionados: Negocio[] = [],
    jornada?: JornadaDoNegocio,
    funil = funilDeTeste(),
  ) {
    entrarComo(papel);
    fixture = TestBed.createComponent(DetalheNegocio);
    fixture.componentRef.setInput('area', 'comercial');
    fixture.componentRef.setInput('negocioId', negocio.id);
    raiz = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http
      .expectOne(`/api/v1/negocios/${negocio.id}`)
      .flush(jornada ? { ...negocio, jornada } : negocio);
    await microtarefas();
    http.expectOne(`/api/v1/funis/${FUNIL_ID}`).flush(funil);
    http
      .expectOne(
        (req) =>
          req.url === '/api/v1/negocios' && req.params.get('contatoId') === negocio.contato.id,
      )
      .flush({
        itens: [negocio, ...relacionados],
        total: 1 + relacionados.length,
        pagina: 1,
        porPagina: 100,
      });
    http
      .expectOne((req) => req.url === '/api/v1/usuarios')
      .flush({
        itens: [
          {
            id: 'u-juliana',
            nome: 'Juliana Alves',
            papel: 'MEMBRO',
            rotuloPapel: 'Comercial',
            area: 'COMERCIAL',
            ativo: true,
            nivel: 'MEMBRO',
          },
          {
            id: 'u-mariana',
            nome: 'Mariana Costa',
            papel: 'MEMBRO',
            rotuloPapel: 'Marketing',
            area: 'MARKETING',
            ativo: true,
            nivel: 'MEMBRO',
          },
        ],
        total: 2,
        pagina: 1,
        porPagina: 100,
      });
    await microtarefas();
    fixture.detectChanges();
    // A linha do tempo (aba padrão).
    for (const pedido of http.match((req) => req.url.endsWith('/linha-do-tempo'))) {
      pedido.flush({ itens: [], total: 0, pagina: 1, porPagina: 20 });
    }
    // Sugestão de contrato e risco de cancelamento (Financeiro): sem nada a mostrar.
    for (const pedido of http.match((req) => req.url.includes('/financeiro/'))) {
      pedido.flush(
        pedido.request.url.includes('sugestao')
          ? { negocioGanho: true, jaTemContrato: true, sugestao: null }
          : { risco: null },
      );
    }
    // Cartão de qualificação do SDR com IA: a IA nunca atendeu.
    for (const pedido of http.match((req) => req.url.startsWith('/api/v1/sdr/'))) {
      pedido.flush({ qualificacao: null });
    }
    await microtarefas();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function seletor(rotulo: string): HTMLSelectElement {
    const campos = [...raiz.querySelectorAll('app-seletor')];
    const campo = campos.find((el) => el.querySelector('label')?.textContent?.includes(rotulo))!;
    return campo.querySelector('select')!;
  }

  function escolher(select: HTMLSelectElement, texto: string) {
    const opcao = [...select.options].find((item) => item.textContent?.includes(texto))!;
    select.value = opcao.value;
    select.dispatchEvent(new Event('change'));
    fixture.detectChanges();
  }

  it('mostra o painel com título, etapa, contato, empresa e as etiquetas', async () => {
    await abrir(
      negocioDeTeste('n1', PROPOSTA, {
        titulo: 'Grupo Castro — piloto',
        empresa: { id: 'e1', nome: 'Grupo Castro' },
        contato: {
          id: 'c1',
          nome: 'Leandro Castro',
          email: 'l@castro.com',
          telefone: '5511987654321',
          etiquetas: ['Estratégico'],
        },
      }),
    );
    const titulo = raiz.querySelector('h2')!.textContent!;
    expect(titulo).toContain('Grupo Castro — piloto');
    expect(titulo).toContain('Proposta');
    expect(raiz.querySelector('a[href="/contatos/c1"]')?.textContent).toContain('Leandro Castro');
    expect(
      raiz.querySelector('button[aria-label="Conversar pelo WhatsApp com Leandro Castro"]'),
    ).not.toBeNull();
    expect(raiz.querySelector('a[href="/empresas/e1"]')?.textContent).toContain('Grupo Castro');
    expect(raiz.textContent).toContain('(11) 98765-4321');
    expect(raiz.textContent).toContain('Estratégico');
  });

  it('o responsável só oferece quem é da área (R5.9)', async () => {
    await abrir(negocioDeTeste('n1', NOVO));
    const opcoes = [...seletor('Responsável').options].map((opcao) => opcao.textContent!.trim());
    expect(opcoes.some((texto) => texto.includes('Juliana Alves'))).toBe(true);
    expect(opcoes.some((texto) => texto.includes('Mariana Costa'))).toBe(false);
  });

  it('mudar a etapa move o negócio e avisa', async () => {
    await abrir(negocioDeTeste('n1', NOVO));
    escolher(seletor('Etapa'), 'Proposta');
    const pedido = http.expectOne('/api/v1/negocios/n1/mover');
    expect(pedido.request.body).toEqual({ etapaId: 'proposta' });
    pedido.flush({ negocio: negocioDeTeste('n1', PROPOSTA), passagens: [] });
    await microtarefas();
    expect(TestBed.inject(AvisosService).lista().at(-1)?.mensagem).toBe(
      '“Negócio n1” movido para Proposta.',
    );
  });

  it('escolher a etapa de perda pede o motivo antes de mover', async () => {
    await abrir(negocioDeTeste('n1', NOVO));
    escolher(seletor('Etapa'), 'Perdido');
    expect(http.match('/api/v1/negocios/n1/mover')).toHaveLength(0);
    const modal = raiz.querySelector('app-motivo-perda dialog')!;
    expect(modal.hasAttribute('open')).toBe(true);
    const campo = modal.querySelector('textarea')!;
    campo.value = 'Sem orçamento este ano';
    campo.dispatchEvent(new Event('input'));
    modal.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    fixture.detectChanges();
    const pedido = http.expectOne('/api/v1/negocios/n1/mover');
    expect(pedido.request.body).toEqual({
      etapaId: 'perdido',
      motivoPerda: 'Sem orçamento este ano',
    });
    pedido.flush({ negocio: negocioDeTeste('n1', PERDIDO), passagens: [] });
  });

  it('negócio ganho: membro não muda a etapa (R5.5) e vê o motivo no menu', async () => {
    await abrir(negocioDeTeste('n1', GANHO), 'COMERCIAL');
    expect(seletor('Etapa').disabled).toBe(true);
    expect(raiz.textContent).toContain('só a liderança do setor, C-level e Admin reabrem');
  });

  it('nível VER (R5.12): só leitura, sem mudar etapa, responsável nem editar dados', async () => {
    await abrir(
      negocioDeTeste('n1', NOVO),
      'LIDER_COMERCIAL',
      [],
      undefined,
      funilDeTeste({ nivel: 'VER' }),
    );
    expect(seletor('Etapa').disabled).toBe(true);
    expect(seletor('Responsável').disabled).toBe(true);
    expect(raiz.textContent).not.toContain('Assumir');
    [...raiz.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
      .find((b) => b.textContent?.includes('Dados'))!
      .click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(raiz.querySelector<HTMLFieldSetElement>('fieldset.dados__campos')?.disabled).toBe(true);
    expect(raiz.querySelector('.dados__acoes')?.hasAttribute('hidden')).toBe(true);
    expect(raiz.textContent).toContain('Você só pode ver este funil');
  });

  it('nível MEMBRO: muda a etapa e edita, mas não reabre negócio fechado', async () => {
    await abrir(
      negocioDeTeste('n1', GANHO),
      'LIDER_COMERCIAL',
      [],
      undefined,
      funilDeTeste({ nivel: 'MEMBRO' }),
    );
    expect(seletor('Etapa').disabled).toBe(true);
    expect(seletor('Responsável').disabled).toBe(false);
  });

  it('jornada: "Gerou" com link para o negócio do outro funil', async () => {
    const origem = negocioDeTeste('n1', GANHO);
    const gerado = negocioDeTeste('cs1', NOVO, {
      titulo: 'Padaria — boas-vindas',
      negocioOrigemId: 'n1',
      funil: { id: 'f-cs', nome: 'Customer Success', area: 'CS' },
    });
    await abrir(origem, 'C_LEVEL', [gerado]);
    const jornada = raiz.querySelector('.jornada')!;
    expect(jornada.textContent).toContain('Gerou');
    expect(jornada.textContent).toContain('Customer Success');
    expect(jornada.querySelector('a')?.getAttribute('href')).toBe('/funis/cs/cs1?funil=f-cs');
  });

  it('jornada: "Veio de" sem acesso ao funil de origem fica sem link', async () => {
    await abrir(negocioDeTeste('n1', NOVO, { negocioOrigemId: 'mkt-1' }));
    const jornada = raiz.querySelector('.jornada')!;
    expect(jornada.textContent).toContain('Veio de');
    expect(jornada.textContent).toContain('você não tem acesso');
    expect(jornada.querySelector('a')).toBeNull();
  });

  it('jornada: sem acesso aos funis vizinhos, "Veio de" e "Gerou" mostram só a área, sem link', async () => {
    await abrir(negocioDeTeste('n1', GANHO, { negocioOrigemId: 'mkt-1' }), 'LIDER_COMERCIAL', [], {
      origem: { id: 'mkt-1', area: 'MARKETING', visivel: false },
      gerados: [{ id: 'cs1', area: 'CS', visivel: false }],
    });
    const itens = [...raiz.querySelectorAll('.jornada__item')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(itens).toEqual([
      'Veio de: negócio em Marketing (sem acesso)',
      'Gerou: negócio em Customer Success (sem acesso)',
    ]);
    expect(raiz.querySelector('.jornada a')).toBeNull();
  });

  it('jornada: origem visível que ainda não chegou na lista do contato não diz "sem acesso"', async () => {
    await abrir(negocioDeTeste('n1', NOVO, { negocioOrigemId: 'mkt-1' }), 'C_LEVEL', [], {
      origem: { id: 'mkt-1', area: 'MARKETING', visivel: true },
      gerados: [],
    });
    const itens = [...raiz.querySelectorAll('.jornada__item')].map((li) =>
      li.textContent?.replace(/\s+/g, ' ').trim(),
    );
    expect(itens).toEqual(['Veio de: Marketing']);
  });

  it('jornada: o gerado que a pessoa vê continua com link (e não se repete)', async () => {
    const gerado = negocioDeTeste('cs1', NOVO, {
      titulo: 'Padaria — boas-vindas',
      negocioOrigemId: 'n1',
      funil: { id: 'f-cs', nome: 'Customer Success', area: 'CS' },
    });
    await abrir(negocioDeTeste('n1', GANHO), 'C_LEVEL', [gerado], {
      origem: null,
      gerados: [{ id: 'cs1', area: 'CS', visivel: true }],
    });
    const itens = [...raiz.querySelectorAll('.jornada__item')];
    expect(itens).toHaveLength(1);
    expect(itens[0].querySelector('a')?.getAttribute('href')).toBe('/funis/cs/cs1?funil=f-cs');
  });

  it('aba Cliente mostra o cadastro do contato do negócio, com os campos personalizados', async () => {
    const negocio = negocioDeTeste('n1', NOVO);
    await abrir(negocio);
    const abas = [...raiz.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
    expect(abas.map((aba) => aba.textContent?.trim())).toEqual([
      'Linha do tempo',
      'Atividades',
      'Dados',
      'Cliente',
    ]);
    abas[3].click();
    fixture.detectChanges();
    await fixture.whenStable();
    http.expectOne(`/api/v1/contatos/${negocio.contato.id}`).flush(
      contatoDeTeste({
        id: negocio.contato.id,
        empresa: null,
        camposPersonalizados: { cidade_do_lead: 'Brasília' },
      }),
    );
    await fixture.whenStable();
    fixture.detectChanges();
    const aba = raiz.querySelector('app-cliente-negocio');
    expect(aba?.textContent).toContain('Cidade do lead');
    expect(aba?.textContent).toContain('Brasília');
  });

  it('aba Dados salva só o que mudou', async () => {
    await abrir(negocioDeTeste('n1', NOVO, { valor: '1000.00' }));
    const aba = [...raiz.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find((botao) =>
      botao.textContent?.includes('Dados'),
    )!;
    aba.click();
    fixture.detectChanges();
    await fixture.whenStable();
    const valor = raiz.querySelector<HTMLInputElement>('input[type="number"]')!;
    valor.value = '2500';
    valor.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    raiz.querySelector('#form-negocio')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const pedido = http.expectOne(
      (req) => req.method === 'PATCH' && req.url === '/api/v1/negocios/n1',
    );
    expect(pedido.request.body).toEqual({ valor: '2500.00' });
    pedido.flush(negocioDeTeste('n1', NOVO, { valor: '2500.00' }));
    await microtarefas();
    expect(TestBed.inject(AvisosService).lista().at(-1)?.mensagem).toBe('Alterações salvas.');
  });

  it('negócio que não existe (ou fora do alcance) mostra o aviso e volta ao quadro', async () => {
    entrarComo('COMERCIAL');
    fixture = TestBed.createComponent(DetalheNegocio);
    fixture.componentRef.setInput('area', 'comercial');
    fixture.componentRef.setInput('negocioId', 'nao-existe');
    raiz = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();
    http
      .expectOne('/api/v1/negocios/nao-existe')
      .flush(
        { statusCode: 404, erro: 'nao_encontrado', mensagem: 'Não encontrado.', requisicaoId: 'r' },
        { status: 404, statusText: 'Not Found' },
      );
    await microtarefas();
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Não encontramos este negócio');
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    [...raiz.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent?.includes('Voltar ao quadro'))!
      .click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(navegar).toHaveBeenCalledWith(['/funis', 'comercial'], {
      queryParamsHandling: 'preserve',
    });
  });
});
