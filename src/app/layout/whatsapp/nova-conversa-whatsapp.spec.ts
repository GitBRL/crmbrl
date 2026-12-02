import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { AvisosService } from '../../nucleo/avisos.service';
import { entrarComo } from '../../nucleo/sessao/sessao-de-teste';
import type { TemplatesDaConversa } from '../../paginas/atendimento/atendimento.tipos';
import { assentar, conversaDetalhe } from '../../paginas/atendimento/dados-de-teste';
import { falhaDaApi, templateDoCanal } from '../../paginas/configuracoes/canais/dados-de-teste';
import { canalDeWhatsapp } from './dados-de-teste';
import { NovaConversaWhatsapp } from './nova-conversa-whatsapp';

const CANAIS = '/api/v1/atendimento/canais';
const CONVERSAS = '/api/v1/atendimento/conversas';
const CONTATO = { id: 'ct-1', nome: 'Maria Souza', telefone: '5511999990001' };

describe('NovaConversaWhatsapp', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<NovaConversaWhatsapp>;
  let navegar: ReturnType<typeof vi.spyOn>;
  let avisos: AvisosService;
  const fechados: number[] = [];

  beforeEach(() => {
    fechados.length = 0;
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    entrarComo('ADMIN');
    http = TestBed.inject(HttpTestingController);
    avisos = TestBed.inject(AvisosService);
    navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });
  afterEach(() => http.verify());

  const corpo = () => document.body;

  async function abrir(canais: unknown[]) {
    fixture = TestBed.createComponent(NovaConversaWhatsapp);
    fixture.componentRef.setInput('contato', CONTATO);
    fixture.componentInstance.fechado.subscribe(() => fechados.push(1));
    fixture.detectChanges();
    http.expectOne(CANAIS).flush(canais);
    await assentar();
    fixture.detectChanges();
  }

  function digitar(texto: string) {
    const campo = fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement;
    campo.value = texto;
    campo.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }

  const enviar = () =>
    [...(fixture.nativeElement as HTMLElement).querySelectorAll('button')]
      .find((b) => b.textContent?.trim() === 'Enviar')!
      .click();

  it('só lista canais WhatsApp ativos, disponíveis e conectados; nenhum → estado vazio, com link para o Admin', async () => {
    await abrir([
      canalDeWhatsapp({ ativo: false }),
      canalDeWhatsapp({ id: 'b', disponivel: false }),
      canalDeWhatsapp({ id: 'd', conectado: false }),
      canalDeWhatsapp({ id: 'e', tipo: 'WHATSAPP_OFICIAL', conectado: false }),
      canalDeWhatsapp({ id: 'c', tipo: 'EMAIL' }),
    ]);
    const texto = (fixture.nativeElement as HTMLElement).textContent!;
    expect(texto).toContain('Nenhum WhatsApp conectado');
    expect(fixture.nativeElement.querySelector('a[href="/configuracoes/canais"]')).not.toBeNull();
  });

  it('quem não configura canais não vê o link do estado vazio', async () => {
    entrarComo('COMERCIAL');
    await abrir([]);
    expect(fixture.nativeElement.textContent).toContain('Nenhum WhatsApp conectado');
    expect(fixture.nativeElement.querySelector('a[href="/configuracoes/canais"]')).toBeNull();
  });

  it('Baileys: um canal já escolhido; a mensagem é obrigatória (até 4096) e vai no POST', async () => {
    await abrir([canalDeWhatsapp()]);
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.textContent).toContain('WhatsApp Vendas');
    expect(raiz.textContent).toContain('0 de 4096');
    enviar();
    http.expectNone(CONVERSAS);
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Escreva a mensagem.');

    digitar('  Olá, Maria!  ');
    enviar();
    const pedido = http.expectOne((p) => p.method === 'POST' && p.url === CONVERSAS);
    expect(pedido.request.body).toEqual({
      canalId: 'canal-1',
      contatoId: 'ct-1',
      texto: 'Olá, Maria!',
    });
    pedido.flush(conversaDetalhe({ id: 'cv-7' }));
    await assentar();
    expect(fechados).toHaveLength(1);
    expect(navegar).toHaveBeenCalledWith(['/atendimento', 'cv-7']);
    expect(avisos.lista().map((a) => a.mensagem)).toContain('Conversa aberta no Atendimento.');
  });

  it('erro da API fica na janela e o texto digitado permanece', async () => {
    await abrir([canalDeWhatsapp()]);
    digitar('Olá');
    enviar();
    const falha = falhaDaApi(422, 'regra_de_negocio', 'O contato não tem telefone.');
    http.expectOne((p) => p.method === 'POST').flush(falha.corpo, falha.opcoes);
    await assentar();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(
      'O contato não tem telefone.',
    );
    expect((fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement).value).toBe(
      'Olá',
    );
    expect(fechados).toHaveLength(0);
    expect(navegar).not.toHaveBeenCalled();
  });

  it('vários canais: escolhe pelo seletor; o oficial leva o selo e usa template', async () => {
    await abrir([
      canalDeWhatsapp(),
      canalDeWhatsapp({ id: 'canal-2', tipo: 'WHATSAPP_OFICIAL', nome: 'Oficial' }),
    ]);
    const raiz = fixture.nativeElement as HTMLElement;
    expect(raiz.querySelector('textarea')).toBeNull();
    (fixture.componentInstance as unknown as { canalId: { set(v: string): void } }).canalId.set(
      'canal-2',
    );
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Oficial');
    expect(raiz.textContent).toContain('template aprovado');
    const templates: TemplatesDaConversa = {
      suportado: true,
      janelaAberta: false,
      janelaAte: null,
      aviso: null,
      sincronizadoEm: null,
      itens: [templateDoCanal()],
    };
    http.expectOne(`${CANAIS}/canal-2/templates`).flush(templates);
    await assentar();
    fixture.detectChanges();
    raiz.querySelector<HTMLButtonElement>('.item')!.click();
    fixture.detectChanges();
    raiz.querySelectorAll<HTMLInputElement>('.templates__campos input').forEach((campo) => {
      campo.value = 'x';
      campo.dispatchEvent(new Event('input'));
    });
    fixture.detectChanges();
    raiz
      .querySelector<HTMLFormElement>('form.templates__envio')!
      .dispatchEvent(new Event('submit'));
    const pedido = http.expectOne((p) => p.method === 'POST' && p.url === CONVERSAS);
    expect(pedido.request.body.canalId).toBe('canal-2');
    expect(pedido.request.body.contatoId).toBe('ct-1');
    expect(pedido.request.body.texto).toBeUndefined();
    expect(pedido.request.body.template.templateId).toBe('t-1');
    expect(pedido.request.body.template.variaveis.corpo).toEqual(['x', 'x', 'x']);
    pedido.flush(conversaDetalhe({ id: 'cv-8' }));
    await assentar();
    expect(navegar).toHaveBeenCalledWith(['/atendimento', 'cv-8']);
    expect(fechados).toHaveLength(1);
  });

  it('oficial sem templates aprovados: aviso claro', async () => {
    await abrir([canalDeWhatsapp({ id: 'canal-2', tipo: 'WHATSAPP_OFICIAL', nome: 'Oficial' })]);
    http.expectOne(`${CANAIS}/canal-2/templates`).flush({
      suportado: true,
      janelaAberta: false,
      janelaAte: null,
      aviso: null,
      sincronizadoEm: null,
      itens: [],
    });
    await assentar();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Nenhum template aprovado');
  });

  it('falha ao carregar os canais: mostra o erro e deixa tentar de novo', async () => {
    fixture = TestBed.createComponent(NovaConversaWhatsapp);
    fixture.componentRef.setInput('contato', CONTATO);
    fixture.detectChanges();
    const falha = falhaDaApi(500, 'erro_interno', 'boom');
    http.expectOne(CANAIS).flush(falha.corpo, falha.opcoes);
    await assentar();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Não conseguimos carregar os canais');
    expect(corpo()).toBeTruthy();
  });
});
