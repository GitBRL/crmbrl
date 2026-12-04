import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { canalDeWhatsapp } from '../../layout/whatsapp/dados-de-teste';
import { entrarComo } from '../../nucleo/sessao/sessao-de-teste';
import { contatoDeTeste } from '../contatos/dados-de-teste';
import { assentar, conversaDetalhe, conversaResumo, paginaConversas } from './dados-de-teste';
import { ATRASO_BUSCA_CONTATO_MS, NovoAtendimento } from './novo-atendimento';

const CONTATOS = '/api/v1/contatos';
const CONVERSAS = '/api/v1/atendimento/conversas';
const CANAIS = '/api/v1/atendimento/canais';

describe('NovoAtendimento', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NovoAtendimento>;
  let navegar: ReturnType<typeof vi.spyOn>;
  const fechados: number[] = [];
  const maria = contatoDeTeste({ id: 'ct-1', nome: 'Maria Souza', telefone: '5511999990001' });

  beforeEach(() => {
    fechados.length = 0;
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    entrarComo('ADMIN');
    http = TestBed.inject(HttpTestingController);
    navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    fixture = TestBed.createComponent(NovoAtendimento);
    fixture.componentInstance.fechado.subscribe(() => fechados.push(1));
    fixture.detectChanges();
  });
  afterEach(() => {
    vi.useRealTimers();
    http.verify();
  });

  const raiz = () => fixture.nativeElement as HTMLElement;
  const botao = (rotulo: string) =>
    [...raiz().querySelectorAll('button, a')].find(
      (b) => b.textContent?.trim() === rotulo,
    ) as HTMLElement;

  function digitarEm(seletor: string, valor: string, indice = 0) {
    const campo = raiz().querySelectorAll(seletor)[indice] as HTMLInputElement;
    campo.value = valor;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  async function buscarEEscolher(conversaAberta = false) {
    vi.useFakeTimers();
    digitarEm('input', 'maria');
    await vi.advanceTimersByTimeAsync(ATRASO_BUSCA_CONTATO_MS);
    vi.useRealTimers();
    const busca = http.expectOne((r) => r.url === CONTATOS);
    expect(busca.request.params.get('busca')).toBe('maria');
    busca.flush({ itens: [maria], total: 1, pagina: 1, porPagina: 8 });
    await assentar();
    fixture.detectChanges();
    (raiz().querySelector('.novo__contato') as HTMLElement).click();
    const conferencia = http.expectOne((r) => r.url === CONVERSAS);
    expect(conferencia.request.params.get('contatoId')).toBe('ct-1');
    conferencia.flush(paginaConversas(conversaAberta ? [conversaResumo({ id: 'cv-9' })] : []));
    await assentar();
    fixture.detectChanges();
  }

  async function irParaMensagem(canais: unknown[]) {
    await buscarEEscolher();
    botao('Continuar').click();
    http.expectOne(CANAIS).flush(canais);
    await assentar();
    fixture.detectChanges();
  }

  it('a busca de contato espera a pausa e lista o resultado', async () => {
    await buscarEEscolher();
    expect(raiz().textContent).toContain('Maria Souza');
    expect(raiz().textContent).toContain('Escolhido:');
  });

  it('contato com conversa aberta mostra o aviso e o link, e não deixa continuar', async () => {
    await buscarEEscolher(true);
    expect(raiz().textContent).toContain('Este contato já tem uma conversa aberta.');
    const link = raiz().querySelector('a[href="/atendimento/cv-9"]') as HTMLElement;
    expect(link.textContent).toContain('Abrir conversa');
    expect((botao('Continuar') as HTMLButtonElement).disabled).toBe(true);
  });

  it('novo contato valida o telefone, cria pela API e avança', async () => {
    botao('Novo contato').click();
    fixture.detectChanges();
    digitarEm('input', 'João Lima', 0);
    digitarEm('input', '123', 1);
    botao('Criar e continuar').click();
    fixture.detectChanges();
    http.expectNone(CONTATOS);
    expect(raiz().textContent).toContain('Digite o telefone com DDD');

    digitarEm('input', '(11) 98765-4321', 1);
    botao('Criar e continuar').click();
    const criar = http.expectOne((r) => r.method === 'POST' && r.url === CONTATOS);
    expect(criar.request.body).toMatchObject({ nome: 'João Lima', telefone: '5511987654321' });
    criar.flush({
      criado: true,
      contato: contatoDeTeste({ id: 'ct-2', nome: 'João Lima', telefone: '5511987654321' }),
    });
    await assentar();
    http.expectOne((r) => r.url === CONVERSAS).flush(paginaConversas([]));
    await assentar();
    http.expectOne(CANAIS).flush([canalDeWhatsapp()]);
    await assentar();
    fixture.detectChanges();
    expect(raiz().textContent).toContain('Para João Lima');
    expect(raiz().textContent).toContain('WhatsApp Vendas');
  });

  it('enviar chama iniciarConversa e navega para a conversa nova', async () => {
    await irParaMensagem([canalDeWhatsapp()]);
    digitarEm('textarea', '  Olá, Maria!  ');
    botao('Enviar').click();
    const pedido = http.expectOne((r) => r.method === 'POST' && r.url === CONVERSAS);
    expect(pedido.request.body).toEqual({
      canalId: 'canal-1',
      contatoId: 'ct-1',
      texto: 'Olá, Maria!',
    });
    pedido.flush(conversaDetalhe({ id: 'cv-7' }));
    await assentar();
    expect(fechados).toHaveLength(1);
    expect(navegar).toHaveBeenCalledWith(['/atendimento', 'cv-7']);
  });

  it('erro da API aparece na janela e o texto digitado permanece', async () => {
    await irParaMensagem([canalDeWhatsapp()]);
    digitarEm('textarea', 'Olá');
    botao('Enviar').click();
    http
      .expectOne((r) => r.method === 'POST' && r.url === CONVERSAS)
      .flush(
        { statusCode: 422, error: 'regra_de_negocio', message: 'Número sem WhatsApp.' },
        { status: 422, statusText: 'Unprocessable' },
      );
    await assentar();
    fixture.detectChanges();
    expect(raiz().querySelector('[role="alert"]')).not.toBeNull();
    expect((raiz().querySelector('textarea') as HTMLTextAreaElement).value).toBe('Olá');
    expect(fechados).toHaveLength(0);
  });

  it('e-mail só aparece se o contato tem e-mail e pede assunto', async () => {
    await irParaMensagem([canalDeWhatsapp({ id: 'em', tipo: 'EMAIL', nome: 'Caixa de e-mail' })]);
    expect(raiz().textContent).toContain('Assunto');
    digitarEm('input', 'Proposta', 0);
    digitarEm('textarea', 'Segue a proposta.');
    botao('Enviar').click();
    const pedido = http.expectOne((r) => r.method === 'POST' && r.url === CONVERSAS);
    expect(pedido.request.body).toEqual({
      canalId: 'em',
      contatoId: 'ct-1',
      texto: 'Segue a proposta.',
      assunto: 'Proposta',
    });
    pedido.flush(conversaDetalhe({ id: 'cv-8' }));
    await assentar();
  });

  it('contato sem telefone não oferece WhatsApp', async () => {
    await buscarEEscolher();
    // troca o escolhido por um contato sem telefone
    (
      fixture.componentInstance as unknown as { escolhido: { set(v: unknown): void } }
    ).escolhido.set({ id: 'ct-1', nome: 'Maria Souza', telefone: null, email: null });
    botao('Continuar').click();
    http.expectOne(CANAIS).flush([canalDeWhatsapp()]);
    await assentar();
    fixture.detectChanges();
    expect(raiz().textContent).toContain('Nenhum canal disponível');
  });
});
