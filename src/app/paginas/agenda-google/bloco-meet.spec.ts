import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AvisosService } from '../../nucleo/avisos.service';
import { AgendaGoogleApi } from './agenda-google.api';
import type { DadosGoogleDaAtividade } from './agenda-google.tipos';
import { BlocoMeet, INTERVALO_DA_ESPERA_MS, TENTATIVAS_DA_ESPERA } from './bloco-meet';

const LINK = 'https://meet.google.com/abc-defg-hij';
const OK = { estado: 'OK', erro: null, em: null } as const;
const PENDENTE = { estado: 'PENDENTE', erro: null, em: null } as const;
const texto = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('BlocoMeet', () => {
  let api: { sincronizar: ReturnType<typeof vi.fn> };
  let fixture: ComponentFixture<BlocoMeet>;
  let raiz: HTMLElement;

  function criar(
    dados: DadosGoogleDaAtividade,
    opcoes: { id?: string | null; compacto?: boolean } = {},
  ) {
    fixture = TestBed.createComponent(BlocoMeet);
    fixture.componentRef.setInput('dados', dados);
    fixture.componentRef.setInput('atividadeId', opcoes.id === undefined ? 'a1' : opcoes.id);
    fixture.componentRef.setInput('compacto', opcoes.compacto ?? false);
    raiz = fixture.nativeElement;
    fixture.detectChanges();
  }
  const esperar = async () => {
    for (let i = 0; i < 3; i++) {
      await Promise.resolve();
      fixture.detectChanges();
    }
  };

  beforeEach(() => {
    api = { sincronizar: vi.fn(() => Promise.resolve({})) };
    TestBed.configureTestingModule({ providers: [{ provide: AgendaGoogleApi, useValue: api }] });
  });
  afterEach(() => {
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('mostra o link, Entrar (nova aba, sem opener), Copiar e o estado "Na agenda do Google"', () => {
    criar({
      meetLink: LINK,
      sincronizacao: OK,
      googleEventoLink: 'https://www.google.com/calendar/event?eid=1',
    });
    expect(texto(raiz.querySelector('[data-teste="meet-link"]'))).toBe(LINK);
    const entrar = raiz.querySelector<HTMLAnchorElement>('[data-teste="meet-entrar"]')!;
    expect(entrar.href).toBe(LINK);
    expect(entrar.target).toBe('_blank');
    expect(entrar.rel).toContain('noopener');
    expect(texto(raiz)).toContain('Copiar');
    expect(texto(raiz)).toContain('Abrir no Google Agenda');
    expect(texto(raiz.querySelector('[data-teste="meet-sincronizacao"]'))).toBe(
      'Na agenda do Google',
    );
    expect(raiz.querySelector('[data-teste="meet-sincronizacao"]')?.getAttribute('role')).toBe(
      'status',
    );
  });

  it('não mostra nada sem Meet nem estado, e ignora link que não é do Meet', () => {
    criar({ gerarMeet: true });
    expect(raiz.querySelector('[data-teste="bloco-meet"]')).toBeNull();
    fixture.componentRef.setInput('dados', { meetLink: 'https://mau.example/x' });
    fixture.detectChanges();
    expect(raiz.querySelector('[data-teste="meet-link"]')).toBeNull();
  });

  it('modo compacto: só "Entrar no Meet"', () => {
    criar({ meetLink: LINK, sincronizacao: OK }, { compacto: true });
    const a = raiz.querySelector<HTMLAnchorElement>('[data-teste="meet-compacto"]')!;
    expect(a.href).toBe(LINK);
    expect(raiz.querySelector('[data-teste="bloco-meet"]')).toBeNull();
  });

  it('erro: mostra o motivo como alerta e "Tentar de novo" pede a sincronização e avisa a tela', async () => {
    criar({ sincronizacao: { estado: 'ERRO', erro: 'O Google respondeu 500.', em: null } });
    const estado = raiz.querySelector('[data-teste="meet-sincronizacao"]')!;
    expect(estado.getAttribute('role')).toBe('alert');
    expect(texto(estado)).toContain('Não foi para a agenda do Google');
    expect(texto(estado)).toContain('O Google respondeu 500.');
    const atualizar = vi.fn();
    fixture.componentInstance.atualizar.subscribe(atualizar);
    Array.from(raiz.querySelectorAll('button'))
      .find((b) => texto(b) === 'Tentar de novo')!
      .click();
    await esperar();
    expect(api.sincronizar).toHaveBeenCalledWith('a1');
    expect(atualizar).toHaveBeenCalledTimes(1);
  });

  it('falha ao tentar de novo mostra o erro sem fechar o bloco', async () => {
    api.sincronizar.mockRejectedValueOnce(new Error('x'));
    criar({ sincronizacao: { estado: 'ERRO', erro: null, em: null } });
    Array.from(raiz.querySelectorAll('button'))
      .find((b) => texto(b) === 'Tentar de novo')!
      .click();
    await esperar();
    expect(raiz.querySelectorAll('[role="alert"]').length).toBeGreaterThan(1);
    expect(TestBed.inject(AvisosService)).toBeTruthy();
  });

  it('pendente: pede a atualização da tela a cada 3 s, algumas vezes, e para quando termina', () => {
    vi.useFakeTimers();
    criar({ sincronizacao: PENDENTE });
    const atualizar = vi.fn();
    fixture.componentInstance.atualizar.subscribe(atualizar);
    expect(texto(raiz.querySelector('[data-teste="meet-sincronizacao"]'))).toContain('Enviando');
    vi.advanceTimersByTime(INTERVALO_DA_ESPERA_MS);
    expect(atualizar).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(INTERVALO_DA_ESPERA_MS * (TENTATIVAS_DA_ESPERA + 3));
    expect(atualizar).toHaveBeenCalledTimes(TENTATIVAS_DA_ESPERA);
  });

  it('pendente que termina cancela a espera', () => {
    vi.useFakeTimers();
    criar({ sincronizacao: PENDENTE });
    const atualizar = vi.fn();
    fixture.componentInstance.atualizar.subscribe(atualizar);
    fixture.componentRef.setInput('dados', { sincronizacao: OK, meetLink: LINK });
    fixture.detectChanges();
    vi.advanceTimersByTime(INTERVALO_DA_ESPERA_MS * 3);
    expect(atualizar).not.toHaveBeenCalled();
  });
});
