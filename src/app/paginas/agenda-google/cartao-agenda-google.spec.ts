import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ErroApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { ConfirmacaoService } from '../../nucleo/confirmacao.service';
import { entrarComo } from '../../nucleo/sessao/sessao-de-teste';
import { LoginJanela, type PedidoDeJanela } from '../integracoes/login/login-janela';
import { AgendaGoogleApi } from './agenda-google.api';
import type { ConexaoAgendaGoogle } from './agenda-google.tipos';
import { CartaoAgendaGoogle } from './cartao-agenda-google';

const CONECTADA: ConexaoAgendaGoogle = {
  appConfigurado: true,
  conectada: true,
  estado: 'CONECTADA',
  email: 'ana@exemplo.com',
  conectadaEm: '2026-12-01T12:00:00Z',
  ultimoErro: null,
};
const NAO_CONECTADA: ConexaoAgendaGoogle = {
  ...CONECTADA,
  conectada: false,
  estado: null,
  email: null,
  conectadaEm: null,
};
const texto = (e: Element | null | undefined) => e?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

describe('CartaoAgendaGoogle', () => {
  let fixture: ComponentFixture<CartaoAgendaGoogle>;
  let raiz: HTMLElement;
  let api: Record<'conexao' | 'iniciar' | 'desconectar', ReturnType<typeof vi.fn>>;
  let janela: { entrar: ReturnType<typeof vi.fn>; espera: ReturnType<typeof signal> };

  const esperar = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((r) => setTimeout(r));
      fixture.detectChanges();
    }
  };
  const botao = (rotulo: string) =>
    Array.from(raiz.querySelectorAll('button')).find((b) => texto(b) === rotulo);

  async function criar(
    primeira: ConexaoAgendaGoogle | ErroApi | Promise<never>,
    papel: Parameters<typeof entrarComo>[0] = 'COMERCIAL',
  ) {
    api = {
      conexao: vi.fn(() =>
        primeira instanceof Promise
          ? primeira
          : primeira instanceof ErroApi
            ? Promise.reject(primeira)
            : Promise.resolve(primeira),
      ),
      iniciar: vi.fn(),
      desconectar: vi.fn(() => Promise.resolve()),
    };
    janela = { entrar: vi.fn(), espera: signal(null) };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AgendaGoogleApi, useValue: api },
        { provide: LoginJanela, useValue: janela },
      ],
    });
    entrarComo(papel);
    fixture = TestBed.createComponent(CartaoAgendaGoogle);
    raiz = fixture.nativeElement;
    fixture.detectChanges();
    await esperar();
  }
  afterEach(() => TestBed.resetTestingModule());

  it('carregando: esqueleto com aviso para leitor de tela', async () => {
    await criar(new Promise<never>(() => undefined));
    expect(raiz.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(texto(raiz)).toContain('Carregando a sua agenda do Google');
  });

  it('erro: mostra a falha e "Tentar de novo" consulta de novo', async () => {
    await criar(new ErroApi({ status: 500, codigo: 'erro_interno' }));
    expect(texto(raiz)).toContain('Não conseguimos consultar a agenda do Google');
    api.conexao.mockResolvedValue(CONECTADA);
    botao('Tentar de novo')!.click();
    await esperar();
    expect(texto(raiz)).toContain('Conectada');
  });

  it('sem acesso (403): mensagem simples, sem botão de conectar', async () => {
    await criar(new ErroApi({ status: 403, codigo: 'sem_permissao' }));
    expect(raiz.querySelector('[data-teste="sem-acesso"]')).not.toBeNull();
    expect(botao('Conectar com o Google')).toBeUndefined();
  });

  it('app do Google não configurado: avisa; para o Admin leva às Apps de login', async () => {
    await criar({ ...NAO_CONECTADA, appConfigurado: false });
    expect(raiz.querySelector('[data-teste="app-nao-configurado"]')).not.toBeNull();
    expect(botao('Conectar com o Google')).toBeUndefined();
    expect(texto(raiz)).toContain('Peça ao Admin');
    TestBed.resetTestingModule();
    await criar({ ...NAO_CONECTADA, appConfigurado: false }, 'ADMIN');
    expect(raiz.querySelector('a')?.getAttribute('href')).toBe('/configuracoes/apps-de-login');
  });

  it('não conectada: convida a conectar', async () => {
    await criar(NAO_CONECTADA);
    expect(raiz.querySelector('[data-teste="nao-conectada"]')).not.toBeNull();
    expect(botao('Conectar com o Google')).toBeDefined();
    expect(botao('Desconectar')).toBeUndefined();
  });

  it('conectada: e-mail, selo, "Trocar de conta" e "Desconectar"', async () => {
    await criar(CONECTADA);
    expect(texto(raiz.querySelector('[data-teste="email"]'))).toBe('ana@exemplo.com');
    expect(texto(raiz)).toContain('Conectada');
    expect(botao('Trocar de conta')).toBeDefined();
    expect(botao('Desconectar')).toBeDefined();
  });

  it('RECONECTAR: alerta, selo e botão "Reconectar"', async () => {
    await criar({ ...CONECTADA, estado: 'RECONECTAR', ultimoErro: 'invalid_grant' });
    const alerta = raiz.querySelector('[data-teste="reconectar"]')!;
    expect(alerta.getAttribute('role')).toBe('alert');
    expect(texto(alerta)).toContain('invalid_grant');
    expect(botao('Reconectar')).toBeDefined();
  });

  it('conectar: abre a janela do login e, ao voltar conectado, recarrega e avisa', async () => {
    await criar(NAO_CONECTADA);
    janela.entrar.mockImplementation(async (pedido: PedidoDeJanela) => {
      expect(pedido.app).toBe('google');
      expect(pedido.antes).toBeNull();
      return {
        tipo: 'concluido',
        retorno: {
          app: 'google',
          resultado: 'conectado',
          conexaoId: 'c',
          motivo: null,
          mensagem: null,
        },
      };
    });
    api.conexao.mockResolvedValue(CONECTADA);
    const sucesso = vi.spyOn(TestBed.inject(AvisosService), 'sucesso');
    botao('Conectar com o Google')!.click();
    await esperar();
    expect(janela.entrar).toHaveBeenCalledTimes(1);
    expect(sucesso).toHaveBeenCalledWith('Agenda do Google conectada.');
    expect(texto(raiz.querySelector('[data-teste="email"]'))).toBe('ana@exemplo.com');
  });

  it('a janela consulta a situação pela conexão da própria pessoa', async () => {
    await criar(NAO_CONECTADA);
    let situacao: unknown;
    janela.entrar.mockImplementation(async (pedido: PedidoDeJanela) => {
      api.conexao.mockResolvedValue({ ...CONECTADA, estado: 'RECONECTAR' });
      situacao = await pedido.situacao('c');
      return { tipo: 'desistiu' };
    });
    botao('Conectar com o Google')!.click();
    await esperar();
    expect(situacao).toEqual({
      conectada: true,
      precisaAtencao: true,
      conectadaEm: CONECTADA.conectadaEm,
    });
  });

  it('login com erro mostra o motivo; cancelado só avisa', async () => {
    await criar(NAO_CONECTADA);
    janela.entrar.mockResolvedValueOnce({
      tipo: 'concluido',
      retorno: {
        app: 'google',
        resultado: 'erro',
        conexaoId: null,
        motivo: 'state_vencido',
        mensagem: null,
      },
    });
    botao('Conectar com o Google')!.click();
    await esperar();
    expect(texto(raiz.querySelector('[data-teste="erro-da-acao"]'))).toContain('venceu');

    const info = vi.spyOn(TestBed.inject(AvisosService), 'info');
    janela.entrar.mockResolvedValueOnce({
      tipo: 'concluido',
      retorno: {
        app: 'google',
        resultado: 'cancelado',
        conexaoId: null,
        motivo: null,
        mensagem: null,
      },
    });
    botao('Conectar com o Google')!.click();
    await esperar();
    expect(info).toHaveBeenCalled();
  });

  it('falha ao iniciar o login aparece como alerta no cartão', async () => {
    await criar(NAO_CONECTADA);
    janela.entrar.mockRejectedValueOnce(
      new ErroApi({
        status: 409,
        codigo: 'conflito',
        mensagemDaApi: 'O app do Google não está cadastrado.',
      }),
    );
    botao('Conectar com o Google')!.click();
    await esperar();
    expect(raiz.querySelector('[data-teste="erro-da-acao"]')?.getAttribute('role')).toBe('alert');
  });

  it('desconectar: confirma, apaga e mostra "não conectada"', async () => {
    await criar(CONECTADA);
    botao('Desconectar')!.click();
    await esperar();
    const aberta = TestBed.inject(ConfirmacaoService).aberta();
    expect(aberta?.pedido.titulo).toContain('Desconectar');
    api.conexao.mockResolvedValue(NAO_CONECTADA);
    await aberta?.pedido.executar?.();
    aberta?.responder(true);
    await esperar();
    expect(api.desconectar).toHaveBeenCalled();
    expect(raiz.querySelector('[data-teste="nao-conectada"]')).not.toBeNull();
  });
});
