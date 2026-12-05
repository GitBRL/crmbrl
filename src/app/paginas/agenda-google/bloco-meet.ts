import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { LucideVideo } from '@lucide/angular';

import { erroDaApi } from '../../nucleo/api/erro-api';
import { Botao } from '../../ui/botao/botao';
import { BotaoCopiar } from '../integracoes/comum/botao-copiar';
import { AgendaGoogleApi } from './agenda-google.api';
import {
  type DadosGoogleDaAtividade,
  linkDoEventoValido,
  linkDoMeetValido,
  ROTULO_DA_SINCRONIZACAO,
} from './agenda-google.tipos';

/** A cada quantos ms o bloco pede a atividade de novo enquanto o Google ainda não respondeu. */
export const INTERVALO_DA_ESPERA_MS = 3000;
/** Quantas vezes ele pede (a fila da API costuma terminar em segundos; atrasa se houver muitas reuniões sincronizando ao conectar). */
export const TENTATIVAS_DA_ESPERA = 20;

/**
 * Meet e agenda do Google de uma reunião (G11): o link do Meet com "Copiar" e "Entrar", o estado
 * do envio ao Google e "Tentar de novo" quando deu erro. Enquanto o envio está pendente, pede
 * à tela (`atualizar`) para recarregar a atividade algumas vezes.
 *
 * `compacto` (listas e quadro): só o botão "Entrar no Meet".
 */
@Component({
  selector: 'app-bloco-meet',
  imports: [Botao, BotaoCopiar, LucideVideo],
  template: `
    @if (compacto()) {
      @if (meet(); as link) {
        <a
          class="meet__entrar-compacto"
          [href]="link"
          target="_blank"
          rel="noopener noreferrer"
          data-teste="meet-compacto"
        >
          <svg lucideVideo [size]="14" aria-hidden="true" />
          Entrar no Meet
        </a>
      }
    } @else if (meet() || estado()) {
      <section class="meet" aria-labelledby="bloco-meet-titulo" data-teste="bloco-meet">
        <h3 class="meet__titulo" id="bloco-meet-titulo">Google Meet</h3>
        @if (meet(); as link) {
          <p class="meet__link" data-teste="meet-link">{{ link }}</p>
          <div class="meet__acoes">
            <a
              appBotao
              variante="invertido"
              tamanho="sm"
              [icone]="iconeMeet"
              [href]="link"
              target="_blank"
              rel="noopener noreferrer"
              data-teste="meet-entrar"
              >Entrar no Meet</a
            >
            <app-botao-copiar [texto]="link" oQue="Link do Meet" />
            @if (evento(); as eventoLink) {
              <a
                appBotao
                variante="contorno"
                tamanho="sm"
                [href]="eventoLink"
                target="_blank"
                rel="noopener noreferrer"
                >Abrir no Google Agenda</a
              >
            }
          </div>
        }
        @if (estado(); as situacao) {
          <p
            class="meet__estado"
            [class.meet__estado--erro]="situacao === 'ERRO'"
            [attr.role]="situacao === 'ERRO' ? 'alert' : 'status'"
            data-teste="meet-sincronizacao"
          >
            {{ rotulo() }}
            @if (situacao === 'ERRO' && dados().sincronizacao?.erro; as motivo) {
              <span class="meet__motivo">{{ motivo }}</span>
            }
          </p>
          @if (situacao === 'ERRO') {
            <div class="meet__acoes">
              <button
                appBotao
                type="button"
                variante="contorno"
                tamanho="sm"
                [carregando]="tentando()"
                (click)="tentarDeNovo()"
              >
                Tentar de novo
              </button>
            </div>
          }
        }
        @if (erroDaTentativa(); as mensagem) {
          <p class="meet__estado meet__estado--erro" role="alert">{{ mensagem }}</p>
        }
      </section>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .meet {
      display: grid;
      gap: var(--esp-2);
      min-width: 0;
      padding: var(--esp-4);
      border: 1px solid var(--cor-borda);
      border-radius: var(--raio-lg);
      background: var(--cor-superficie-2);
    }

    .meet__titulo {
      font: var(--fonte-rotulo);
    }

    .meet__link {
      margin: 0;
      font-family: var(--familia-mono);
      font-size: 13px;
      overflow-wrap: anywhere;
    }

    .meet__acoes {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-2);
    }

    .meet__estado {
      display: grid;
      gap: var(--esp-1);
      margin: 0;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .meet__estado--erro {
      color: var(--cor-erro);
      font-weight: 500;
    }

    .meet__motivo {
      color: var(--cor-texto-suave);
      font-weight: 400;
      overflow-wrap: anywhere;
    }

    .meet__entrar-compacto {
      display: inline-flex;
      align-items: center;
      gap: var(--esp-1);
      color: inherit;
      font: var(--fonte-corpo-sm);
      font-weight: 600;
      text-decoration: underline;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BlocoMeet {
  private readonly api = inject(AgendaGoogleApi);
  private readonly destruir = inject(DestroyRef);

  readonly dados = input.required<DadosGoogleDaAtividade>();
  /** Obrigatório para o "Tentar de novo" e a espera; sem ele o bloco só mostra. */
  readonly atividadeId = input<string | null>(null);
  readonly compacto = input(false, { transform: booleanAttribute });
  /** Pede à tela para recarregar a atividade (depois de tentar de novo ou enquanto pendente). */
  readonly atualizar = output<void>();

  protected readonly iconeMeet = LucideVideo;
  protected readonly tentando = signal(false);
  protected readonly erroDaTentativa = signal<string | null>(null);
  protected readonly meet = computed(() => linkDoMeetValido(this.dados().meetLink));
  protected readonly evento = computed(() => linkDoEventoValido(this.dados().googleEventoLink));
  protected readonly estado = computed(() => this.dados().sincronizacao?.estado ?? null);
  protected readonly rotulo = computed(() => {
    const estado = this.estado();
    return estado ? ROTULO_DA_SINCRONIZACAO[estado] : '';
  });

  private temporizador: ReturnType<typeof setTimeout> | null = null;
  private tentativas = 0;

  constructor() {
    effect(() => {
      const pendente = this.estado() === 'PENDENTE' && !!this.atividadeId() && !this.compacto();
      untracked(() => {
        this.parar();
        if (pendente) {
          this.agendar();
        } else {
          this.tentativas = 0;
        }
      });
    });
    this.destruir.onDestroy(() => this.parar());
  }

  protected async tentarDeNovo(): Promise<void> {
    const id = this.atividadeId();
    if (!id || this.tentando()) {
      return;
    }
    this.tentando.set(true);
    this.erroDaTentativa.set(null);
    try {
      await this.api.sincronizar(id);
      this.tentativas = 0;
      this.atualizar.emit();
    } catch (falha) {
      this.erroDaTentativa.set(erroDaApi(falha).resumo);
    } finally {
      this.tentando.set(false);
    }
  }

  private agendar(): void {
    if (this.tentativas >= TENTATIVAS_DA_ESPERA) {
      return;
    }
    this.temporizador = setTimeout(() => {
      this.tentativas += 1;
      this.atualizar.emit();
      // Se a atividade voltar ainda pendente, o efeito não roda (mesmo valor): agenda a próxima.
      this.agendar();
    }, INTERVALO_DA_ESPERA_MS);
  }

  private parar(): void {
    if (this.temporizador) {
      clearTimeout(this.temporizador);
      this.temporizador = null;
    }
  }
}
