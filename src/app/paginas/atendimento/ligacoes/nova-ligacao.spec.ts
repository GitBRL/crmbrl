import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { cursoDeTeste, ligacaoServiceFalso } from '../../../layout/ligacao/ligacoes-stub';
import { LigacaoService } from '../../../nucleo/ligacoes/ligacao.service';
import { LigacoesApi } from '../../../nucleo/ligacoes/ligacoes.api';
import { trescServiceFalso } from '../../../nucleo/tresc-plus/tresc-plus-de-teste';
import { TrescPlusService } from '../../../nucleo/tresc-plus/tresc-plus.service';
import { ContatosApi } from '../../contatos/contatos.api';
import { contatoDeTeste } from '../../contatos/dados-de-teste';
import { NovaLigacao } from './nova-ligacao';

const ATRASO = 300;

async function microtarefas(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

describe('NovaLigacao', () => {
  let falso: ReturnType<typeof ligacaoServiceFalso>;
  let tresc: ReturnType<typeof trescServiceFalso>;
  let contatos: {
    listarContatos: ReturnType<typeof vi.fn>;
    criarContato: ReturnType<typeof vi.fn>;
  };
  const maria = contatoDeTeste({ id: 'ct-1', nome: 'Maria Souza', telefone: '5511999990001' });
  const semFone = contatoDeTeste({ id: 'ct-2', nome: 'Pedro Lima', telefone: null });

  beforeEach(() => {
    falso = ligacaoServiceFalso();
    falso.canais.set([{ id: 'canal-1', nome: 'WhatsApp Oficial', botaoVisivel: true }]);
    tresc = trescServiceFalso();
    contatos = {
      listarContatos: vi.fn(() =>
        of({ itens: [maria, semFone], total: 2, pagina: 1, porPagina: 8 }),
      ),
      criarContato: vi.fn(() => Promise.resolve({ contato: maria })),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: LigacaoService, useValue: falso },
        { provide: TrescPlusService, useValue: tresc },
        { provide: ContatosApi, useValue: contatos },
        {
          provide: LigacoesApi,
          useValue: {
            permissao: vi.fn(() =>
              Promise.resolve({
                contatoId: 'ct-1',
                canalId: 'canal-1',
                situacao: 'CONCEDIDA',
                tipo: 'TEMPORARIA',
                validaAte: '2026-11-09T15:00:00.000Z',
                podeLigar: true,
                pedido: { pode: true, motivo: null, liberaEm: null },
                semRespostaSeguidas: 0,
              }),
            ),
          },
        },
      ],
    });
  });
  afterEach(() => vi.useRealTimers());

  const botao = (raiz: HTMLElement, rotulo: string) =>
    [...raiz.querySelectorAll('button')].find((b) =>
      (b.textContent ?? '').trim().includes(rotulo),
    ) as HTMLButtonElement | undefined;

  async function abrir() {
    const fixture = TestBed.createComponent(NovaLigacao);
    const fechou = vi.fn();
    fixture.componentInstance.fechado.subscribe(fechou);
    fixture.detectChanges();
    const raiz = fixture.nativeElement as HTMLElement;
    return { fixture, raiz, fechou };
  }

  async function buscar(fixture: { detectChanges: () => void }, raiz: HTMLElement) {
    vi.useFakeTimers();
    const campo = raiz.querySelector('input') as HTMLInputElement;
    campo.value = 'ma';
    campo.dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(ATRASO);
    vi.useRealTimers();
    await microtarefas();
    fixture.detectChanges();
  }

  async function escolher(fixture: { detectChanges: () => void }, raiz: HTMLElement, i: number) {
    await buscar(fixture, raiz);
    (raiz.querySelectorAll('.novo__contato')[i] as HTMLElement).click();
    fixture.detectChanges();
  }

  it('escolher um contato com telefone habilita Continuar e mostra os dois meios', async () => {
    const { fixture, raiz } = await abrir();
    expect(botao(raiz, 'Continuar')!.disabled).toBe(true);
    await escolher(fixture, raiz, 0);
    expect(botao(raiz, 'Continuar')!.disabled).toBe(false);
    botao(raiz, 'Continuar')!.click();
    fixture.detectChanges();
    await microtarefas();
    fixture.detectChanges();
    expect(botao(raiz, 'Ligar pelo WhatsApp')).toBeTruthy();
    expect(botao(raiz, 'Ligar pelo 3C+')).toBeTruthy();
    expect(raiz.textContent).toContain('Maria Souza');
  });

  it('os botões de ligar recebem o contato escolhido', async () => {
    const { fixture, raiz } = await abrir();
    await escolher(fixture, raiz, 0);
    botao(raiz, 'Continuar')!.click();
    fixture.detectChanges();
    await microtarefas();
    fixture.detectChanges();
    botao(raiz, 'Ligar pelo 3C+')!.click();
    expect(tresc.ligar).toHaveBeenCalledWith(
      { contatoId: 'ct-1', telefone: '5511999990001' },
      'Maria Souza',
    );
    botao(raiz, 'Ligar pelo WhatsApp')!.click();
    await microtarefas();
    expect(falso.ligar).toHaveBeenCalledWith(
      expect.objectContaining({
        canalId: 'canal-1',
        contato: expect.objectContaining({ id: 'ct-1', nome: 'Maria Souza' }),
      }),
    );
  });

  it('contato sem telefone avisa e não deixa continuar', async () => {
    const { fixture, raiz } = await abrir();
    await escolher(fixture, raiz, 1);
    expect(raiz.querySelector('[role="alert"]')?.textContent).toContain('não tem telefone');
    expect(botao(raiz, 'Continuar')!.disabled).toBe(true);
  });

  it('sem 3C+ só oferece o WhatsApp; sem canal oficial só o 3C+', async () => {
    tresc.disponivel.set(false);
    let t = await abrir();
    await escolher(t.fixture, t.raiz, 0);
    botao(t.raiz, 'Continuar')!.click();
    t.fixture.detectChanges();
    await microtarefas();
    t.fixture.detectChanges();
    expect(botao(t.raiz, 'Ligar pelo WhatsApp')).toBeTruthy();
    expect(botao(t.raiz, 'Ligar pelo 3C+')).toBeUndefined();
    t.fixture.destroy();

    tresc.disponivel.set(true);
    falso.canais.set([]);
    t = await abrir();
    await escolher(t.fixture, t.raiz, 0);
    botao(t.raiz, 'Continuar')!.click();
    t.fixture.detectChanges();
    await microtarefas();
    t.fixture.detectChanges();
    expect(botao(t.raiz, 'Ligar pelo WhatsApp')).toBeUndefined();
    expect(botao(t.raiz, 'Ligar pelo 3C+')).toBeTruthy();
  });

  it('com mais de um canal oficial deixa escolher o número', async () => {
    falso.canais.set([
      { id: 'canal-1', nome: 'Número A', botaoVisivel: true },
      { id: 'canal-2', nome: 'Número B', botaoVisivel: true },
    ]);
    const { fixture, raiz } = await abrir();
    await escolher(fixture, raiz, 0);
    botao(raiz, 'Continuar')!.click();
    fixture.detectChanges();
    await microtarefas();
    fixture.detectChanges();
    expect(raiz.textContent).toContain('Número da empresa');
  });

  it('fecha quando uma ligação começa', async () => {
    const { fixture, fechou } = await abrir();
    expect(fechou).not.toHaveBeenCalled();
    falso.emCurso.set(cursoDeTeste());
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fechou).toHaveBeenCalledTimes(1);
  });

  it('Cancelar fecha a janela', async () => {
    const { raiz, fechou } = await abrir();
    botao(raiz, 'Cancelar')!.click();
    expect(fechou).toHaveBeenCalledTimes(1);
  });
});
