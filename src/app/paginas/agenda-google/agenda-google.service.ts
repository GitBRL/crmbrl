import { computed, inject, Injectable, signal } from '@angular/core';

import { type ErroApi, erroDaApi } from '../../nucleo/api/erro-api';
import { AgendaGoogleApi } from './agenda-google.api';
import type { ConexaoAgendaGoogle } from './agenda-google.tipos';

/**
 * A conexão da agenda do Google da pessoa logada, compartilhada pelo Meu perfil e pelo formulário
 * de reunião (um pedido só; `recarregar` depois de conectar ou desconectar).
 */
@Injectable({ providedIn: 'root' })
export class AgendaGoogleService {
  private readonly api = inject(AgendaGoogleApi);

  private readonly _conexao = signal<ConexaoAgendaGoogle | null>(null);
  private readonly _carregando = signal(false);
  private readonly _erro = signal<ErroApi | null>(null);
  private pedido: Promise<void> | null = null;

  readonly conexao = this._conexao.asReadonly();
  readonly carregando = this._carregando.asReadonly();
  readonly erro = this._erro.asReadonly();
  /** A agenda está conectada e funcionando (não pede para entrar de novo). */
  readonly pronta = computed(() => {
    const conexao = this._conexao();
    return !!conexao && conexao.conectada && conexao.estado !== 'RECONECTAR';
  });

  private readonly _conectados = signal<ReadonlySet<string> | null>(null);
  private pedidoConectados: Promise<void> | null = null;
  /** Quem tem a agenda conectada (`null` até carregar ou se a consulta falhou). */
  readonly conectados = this._conectados.asReadonly();

  /** Carrega, uma vez, quem tem a agenda conectada (opções de Meet de outro responsável). */
  garantirConectados(): Promise<void> {
    if (this._conectados() || this.pedidoConectados) {
      return this.pedidoConectados ?? Promise.resolve();
    }
    this.pedidoConectados = this.api
      .usuariosConectados()
      .then((ids) => this._conectados.set(new Set(ids)))
      .catch(() => undefined)
      .finally(() => (this.pedidoConectados = null));
    return this.pedidoConectados;
  }

  /** Carrega uma vez; chamadas seguintes reaproveitam o resultado. */
  garantir(): Promise<void> {
    if (this._conexao() || this.pedido) {
      return this.pedido ?? Promise.resolve();
    }
    return this.recarregar();
  }

  recarregar(): Promise<void> {
    if (this.pedido) {
      return this.pedido;
    }
    this._conectados.set(null);
    this._carregando.set(true);
    this._erro.set(null);
    this.pedido = this.api
      .conexao()
      .then((conexao) => this._conexao.set(conexao))
      .catch((falha: unknown) => this._erro.set(erroDaApi(falha)))
      .finally(() => {
        this._carregando.set(false);
        this.pedido = null;
      });
    return this.pedido;
  }
}
