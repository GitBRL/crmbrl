import { ChangeDetectionStrategy, Component, inject, input, signal, effect } from '@angular/core';

import { type ErroApi, erroDaApi } from '../../nucleo/api/erro-api';
import { formatarDataHora } from '../../nucleo/formatos';
import { Botao } from '../../ui/botao/botao';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { Selo } from '../../ui/selo/selo';
import { AgendaGoogleApi } from './agenda-google.api';
import type { ConexaoDeUsuarioGoogle } from './agenda-google.tipos';

/**
 * Quem conectou a agenda do Google (só o Admin; vai no cartão do Google em Apps de login).
 * `versao` muda quando o Admin salva ou remove o app: a lista é consultada de novo.
 */
@Component({
  selector: 'app-conexoes-google',
  imports: [Botao, Esqueleto, Selo],
  template: `
    <section class="conexoes" aria-labelledby="conexoes-google-titulo" data-teste="conexoes-google">
      <h4 class="conexoes__titulo" id="conexoes-google-titulo">Quem conectou a agenda</h4>
      @if (carregando()) {
        <div aria-busy="true">
          <p class="visualmente-oculto" role="status">Carregando as agendas conectadas…</p>
          <app-esqueleto forma="bloco" altura="4rem" />
        </div>
      } @else if (erro(); as falha) {
        <p class="conexoes__erro" role="alert">
          Não conseguimos listar as agendas conectadas. {{ falha.resumo }}
        </p>
        <div>
          <button appBotao type="button" variante="contorno" tamanho="sm" (click)="carregar()">
            Tentar de novo
          </button>
        </div>
      } @else if (lista().length === 0) {
        <p class="conexoes__nota" data-teste="conexoes-vazio">
          Ninguém conectou a agenda ainda. Cada pessoa conecta a própria em Configurações > Meu
          perfil.
        </p>
      } @else {
        <ul class="conexoes__lista">
          @for (conexao of lista(); track conexao.usuario.id) {
            <li class="conexoes__item">
              <span class="conexoes__quem">
                <strong>{{ conexao.usuario.nome }}</strong>
                @if (conexao.email) {
                  <span class="conexoes__nota">{{ conexao.email }}</span>
                }
              </span>
              @if (conexao.estado === 'RECONECTAR') {
                <app-selo variante="coral" ponto>Reconectar</app-selo>
              } @else {
                <app-selo variante="menta" ponto>Conectada</app-selo>
              }
              @if (conexao.estado === 'RECONECTAR' && conexao.ultimoErro) {
                <span class="conexoes__nota conexoes__detalhe">{{ conexao.ultimoErro }}</span>
              } @else if (conexao.conectadaEm) {
                <span class="conexoes__nota conexoes__detalhe"
                  >desde {{ dataHora(conexao.conectadaEm) }}</span
                >
              }
            </li>
          }
        </ul>
      }
    </section>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .conexoes {
      display: grid;
      gap: var(--esp-2);
      min-width: 0;
    }

    .conexoes__titulo {
      font: var(--fonte-rotulo);
    }

    .conexoes__lista {
      display: grid;
      gap: var(--esp-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .conexoes__item {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--esp-1) var(--esp-3);
      min-width: 0;
    }

    .conexoes__quem {
      display: grid;
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .conexoes__nota {
      margin: 0;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .conexoes__detalhe {
      overflow-wrap: anywhere;
    }

    .conexoes__erro {
      margin: 0;
      color: var(--cor-erro);
      font: var(--fonte-corpo-sm);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConexoesGoogle {
  private readonly api = inject(AgendaGoogleApi);

  readonly versao = input<unknown>(null);

  protected readonly lista = signal<readonly ConexaoDeUsuarioGoogle[]>([]);
  protected readonly carregando = signal(true);
  protected readonly erro = signal<ErroApi | null>(null);
  protected readonly dataHora = formatarDataHora;

  constructor() {
    effect(() => {
      this.versao();
      void this.carregar();
    });
  }

  protected async carregar(): Promise<void> {
    this.carregando.set(true);
    this.erro.set(null);
    try {
      this.lista.set(await this.api.conexoes());
    } catch (falha) {
      this.erro.set(erroDaApi(falha));
    } finally {
      this.carregando.set(false);
    }
  }
}
