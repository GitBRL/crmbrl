import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { entrarComo } from '../../nucleo/sessao/sessao-de-teste';
import { AgendaGoogleApi } from './agenda-google.api';
import type { ConexaoAgendaGoogle } from './agenda-google.tipos';
import { OpcoesMeet } from './opcoes-meet';

const CONECTADA: ConexaoAgendaGoogle = {
  appConfigurado: true,
  conectada: true,
  estado: 'CONECTADA',
  email: 'ana@exemplo.com',
  conectadaEm: '2026-12-01T12:00:00Z',
  ultimoErro: null,
};
const texto = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('OpcoesMeet', () => {
  let conexao: ReturnType<typeof vi.fn>;
  let fixture: ComponentFixture<OpcoesMeet>;
  let raiz: HTMLElement;

  const caixas = () =>
    Array.from(raiz.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'));
  const esperar = async () => {
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  };

  let conectados: ReturnType<typeof vi.fn>;

  async function criar(
    c: ConexaoAgendaGoogle | Error,
    responsavelId: string | null = null,
    ids: readonly string[] | Error = [],
  ) {
    conectados = vi.fn(() => (ids instanceof Error ? Promise.reject(ids) : Promise.resolve(ids)));
    conexao = vi.fn(() => (c instanceof Error ? Promise.reject(c) : Promise.resolve(c)));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AgendaGoogleApi, useValue: { conexao, usuariosConectados: conectados } },
      ],
    });
    entrarComo('COMERCIAL');
    fixture = TestBed.createComponent(OpcoesMeet);
    fixture.componentRef.setInput('responsavelId', responsavelId);
    raiz = fixture.nativeElement;
    fixture.detectChanges();
    await esperar();
  }
  afterEach(() => TestBed.resetTestingModule());
  beforeEach(() => undefined);

  it('agenda conectada: Meet já marcado, convite desmarcado, sem dica', async () => {
    await criar(CONECTADA);
    expect(caixas().map((c) => c.checked)).toEqual([true, false]);
    expect(caixas().every((c) => !c.disabled)).toBe(true);
    expect(raiz.querySelector('[data-teste="dica-meet"]')).toBeNull();
  });

  it('marcar e desmarcar muda os valores; sem mexer eles ficam nulos (o padrão da API)', async () => {
    await criar(CONECTADA);
    expect(fixture.componentInstance.gerarMeet()).toBeNull();
    caixas()[1].click();
    caixas()[0].click();
    await esperar();
    expect(fixture.componentInstance.convidarContato()).toBe(true);
    expect(fixture.componentInstance.gerarMeet()).toBe(false);
  });

  it('sem agenda conectada: caixas desligadas e dica com link para o Meu perfil', async () => {
    await criar({ ...CONECTADA, conectada: false, estado: null, email: null });
    expect(caixas().every((c) => c.disabled && !c.checked)).toBe(true);
    const dica = raiz.querySelector('[data-teste="dica-meet"]')!;
    expect(texto(dica)).toContain('Conecte a sua agenda do Google');
    expect(dica.querySelector('a')?.getAttribute('href')).toBe('/configuracoes/perfil');
  });

  it('RECONECTAR: desligadas e a dica pede para entrar de novo', async () => {
    await criar({ ...CONECTADA, estado: 'RECONECTAR' });
    expect(caixas().every((c) => c.disabled)).toBe(true);
    expect(texto(raiz)).toContain('pediu para você entrar de novo');
  });

  it('app do Google não configurado: avisa e não sugere conectar', async () => {
    await criar({ ...CONECTADA, appConfigurado: false, conectada: false, estado: null });
    expect(texto(raiz)).toContain('não cadastrou o app do Google');
    expect(raiz.querySelector('a')).toBeNull();
  });

  it('outro responsável sem agenda conectada: caixas desligadas e dica clara', async () => {
    await criar(CONECTADA, 'outra-pessoa', ['alguem-mais']);
    expect(conectados).toHaveBeenCalledTimes(1);
    expect(caixas().every((c) => c.disabled && !c.checked)).toBe(true);
    expect(texto(raiz.querySelector('[data-teste="dica-meet"]'))).toContain(
      'ainda não conectou a agenda do Google',
    );
  });

  it('outro responsável conectado: caixas livres e Meet marcado', async () => {
    await criar(CONECTADA, 'outra-pessoa', ['outra-pessoa']);
    expect(caixas().every((c) => !c.disabled)).toBe(true);
    expect(caixas()[0].checked).toBe(true);
    expect(raiz.querySelector('[data-teste="dica-meet"]')).toBeNull();
  });

  it('outro responsável e a lista não carregou: caixas livres e dica de que a API decide', async () => {
    await criar(CONECTADA, 'outra-pessoa', new Error('rede'));
    expect(caixas().every((c) => !c.disabled)).toBe(true);
    expect(texto(raiz.querySelector('[data-teste="dica-meet"]'))).toContain(
      'Vale se o responsável tiver a agenda do Google conectada',
    );
  });

  it('falha ao consultar: dica discreta, nada quebra', async () => {
    await criar(new Error('rede'));
    expect(texto(raiz.querySelector('[data-teste="dica-meet"]'))).toContain(
      'Não deu para conferir',
    );
  });
});
