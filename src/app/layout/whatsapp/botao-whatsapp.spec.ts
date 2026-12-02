import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';

import { entrarComo } from '../../nucleo/sessao/sessao-de-teste';
import {
  assentar,
  conversaResumo,
  paginaConversas,
} from '../../paginas/atendimento/dados-de-teste';
import { BotaoWhatsapp } from './botao-whatsapp';
import { canalDeWhatsapp } from './dados-de-teste';

const CONTATO = { id: 'ct-1', nome: 'Maria Souza', telefone: '5511999990001' };

describe('BotaoWhatsapp', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<BotaoWhatsapp>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    entrarComo('COMERCIAL');
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  const raiz = () => fixture.nativeElement as HTMLElement;
  const botao = () => raiz().querySelector<HTMLButtonElement>('button');

  function criar(entradas: Record<string, unknown> = {}) {
    fixture = TestBed.createComponent(BotaoWhatsapp);
    fixture.componentRef.setInput('contato', CONTATO);
    for (const [chave, valor] of Object.entries(entradas)) {
      fixture.componentRef.setInput(chave, valor);
    }
    fixture.detectChanges();
  }

  const buscaDaConversa = () =>
    http.expectOne(
      (pedido) =>
        pedido.url === '/api/v1/atendimento/conversas' && pedido.params.get('contatoId') === 'ct-1',
    );

  it('quem não usa o Atendimento (Marketing) não vê o botão', () => {
    entrarComo('MARKETING');
    criar();
    expect(botao()).toBeNull();
  });

  it('tem o nome acessível "Conversar pelo WhatsApp com <nome>"', () => {
    criar();
    expect(botao()!.getAttribute('aria-label')).toBe('Conversar pelo WhatsApp com Maria Souza');
  });

  it('contato sem telefone: desabilitado com o motivo; nas listas, some', () => {
    criar({ contato: { ...CONTATO, telefone: null } });
    expect(botao()!.disabled).toBe(true);
    expect(botao()!.getAttribute('aria-label')).toContain('contato sem telefone');
    expect(botao()!.getAttribute('title')).toBe('Contato sem telefone');
    fixture.destroy();
    criar({ contato: { ...CONTATO, telefone: null }, esconderSemTelefone: true });
    expect(botao()).toBeNull();
  });

  it('com conversa em aberto no WhatsApp, navega para ela no Atendimento', async () => {
    const navegar = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    criar();
    botao()!.click();
    const pedido = buscaDaConversa();
    expect(pedido.request.params.getAll('status')).toEqual(['ABERTA', 'PENDENTE']);
    expect(pedido.request.params.getAll('tipoCanal')).toEqual(['WHATSAPP', 'WHATSAPP_OFICIAL']);
    pedido.flush(paginaConversas([conversaResumo({ id: 'cv-9' })]));
    await assentar();
    fixture.detectChanges();
    expect(navegar).toHaveBeenCalledWith(['/atendimento', 'cv-9']);
    expect(raiz().querySelector('app-nova-conversa-whatsapp')).toBeNull();
  });

  it('sem conversa em aberto, abre a janela (e carrega os canais)', async () => {
    criar();
    botao()!.click();
    buscaDaConversa().flush(paginaConversas([]));
    await assentar();
    fixture.detectChanges();
    expect(raiz().querySelector('app-nova-conversa-whatsapp')).not.toBeNull();
    http.expectOne('/api/v1/atendimento/canais').flush([canalDeWhatsapp()]);
  });

  it('ao fechar a janela, o foco volta ao botão que a abriu', async () => {
    criar();
    botao()!.click();
    buscaDaConversa().flush(paginaConversas([]));
    await assentar();
    fixture.detectChanges();
    http.expectOne('/api/v1/atendimento/canais').flush([canalDeWhatsapp()]);
    (document.activeElement as HTMLElement | null)?.blur();
    (fixture.componentInstance as unknown as { fecharJanela(): void }).fecharJanela();
    fixture.detectChanges();
    await new Promise((resolver) => setTimeout(resolver));
    expect(raiz().querySelector('app-nova-conversa-whatsapp')).toBeNull();
    expect(document.activeElement).toBe(botao());
  });

  it('se a busca da conversa falhar, a janela abre mesmo assim', async () => {
    criar();
    botao()!.click();
    buscaDaConversa().flush({ erro: 'erro_interno' }, { status: 500, statusText: 'x' });
    await assentar();
    fixture.detectChanges();
    expect(raiz().querySelector('app-nova-conversa-whatsapp')).not.toBeNull();
    http.expectOne('/api/v1/atendimento/canais').flush([]);
  });

  it('sem botão (item de menu): iniciar() faz o mesmo e avisa ao concluir', async () => {
    vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    criar({ semBotao: true });
    const concluidos: number[] = [];
    fixture.componentInstance.concluido.subscribe(() => concluidos.push(1));
    expect(botao()).toBeNull();
    const iniciando = fixture.componentInstance.iniciar();
    buscaDaConversa().flush(paginaConversas([conversaResumo({ id: 'cv-1' })]));
    await iniciando;
    expect(concluidos).toHaveLength(1);
  });
});
