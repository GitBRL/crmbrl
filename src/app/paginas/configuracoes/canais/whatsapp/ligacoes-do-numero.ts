import {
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
import { LucideLoaderCircle, LucidePhone } from '@lucide/angular';

import { erroDaApi } from '../../../../nucleo/api/erro-api';
import { AvisosService } from '../../../../nucleo/avisos.service';
import { ConfirmacaoService } from '../../../../nucleo/confirmacao.service';
import { Botao } from '../../../../ui/botao/botao';
import { formatarTelefone } from '../../textos';
import { CanaisApi } from '../canais.api';
import type { LigacoesDoNumero } from '../canais.modelos';

/** Enquanto espera a leitura do QR, o estado é conferido a cada 3 s (o QR renova sozinho). */
export const INTERVALO_LIGACOES_MS = 3_000;

const SEM_LIGACOES: LigacoesDoNumero = {
  ativas: false,
  estado: 'DESCONECTADO',
  qr: null,
  qrExpiraEm: null,
  telefone: null,
  conectadoEm: null,
  motivo: null,
};

/**
 * "Fazer e atender ligações pelo CRM" do WhatsApp não oficial (G14): liga o segundo aparelho do
 * número (QR como o do número), mostra se está conectado e desconecta. Com a opção ligada, a
 * recusa automática de ligações deixa de valer (o pai explica isso).
 */
@Component({
  selector: 'app-ligacoes-do-numero',
  imports: [Botao, LucideLoaderCircle],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styles: `
    :host {
      display: grid;
      gap: var(--esp-3, 0.75rem);
    }
    .ligacoes__texto {
      margin: 0;
      color: var(--cor-texto-fraco);
      font-size: var(--fonte-corpo-pequeno, 0.875rem);
    }
    .ligacoes__estado {
      display: flex;
      align-items: center;
      gap: var(--esp-2, 0.5rem);
      margin: 0;
      font-weight: 500;
    }
    .ligacoes__qr {
      display: grid;
      justify-items: start;
      gap: var(--esp-2, 0.5rem);
    }
    .ligacoes__qr img {
      inline-size: min(100%, 15rem);
      block-size: auto;
      background: #fff;
      padding: 0.5rem;
      border-radius: var(--raio-md, 0.5rem);
    }
    .ligacoes__passos {
      margin: 0;
      padding-inline-start: 1.25rem;
      color: var(--cor-texto-fraco);
      font-size: var(--fonte-corpo-pequeno, 0.875rem);
    }
    .ligacoes__acoes {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-2, 0.5rem);
    }
    .ligacoes__erro {
      margin: 0;
      color: var(--cor-erro, #b3261e);
    }
  `,
  template: `
    <p class="ligacoes__texto">
      Com esta opção, as ligações de voz deste número tocam no CRM e você liga para os contatos pelo
      botão “Ligar”. O CRM entra como um segundo aparelho conectado do número, como o WhatsApp Web;
      as mensagens continuam como estão.
    </p>

    @switch (visao()) {
      @case ('desligado') {
        <div class="ligacoes__acoes">
          <button
            appBotao
            type="button"
            variante="invertido"
            [icone]="iconePhone"
            [carregando]="ocupado()"
            [disabled]="!numeroConectado()"
            (click)="ativar()"
          >
            Fazer e atender ligações pelo CRM
          </button>
        </div>
        @if (!numeroConectado()) {
          <p class="ligacoes__texto">Conecte o número com o QR antes de ativar as ligações.</p>
        }
      }
      @case ('qr') {
        <div class="ligacoes__qr">
          @if (estado().qr; as imagem) {
            <img
              [src]="imagem"
              width="240"
              height="240"
              alt="QR para conectar as ligações: leia com o celular do número"
            />
          } @else {
            <p class="ligacoes__estado" role="status">
              <svg lucideLoaderCircle [size]="18" />
              Gerando o código…
            </p>
          }
        </div>
        <ol class="ligacoes__passos">
          <li>No celular do número, abra o WhatsApp.</li>
          <li>
            Toque em <strong>Aparelhos conectados</strong> e depois em
            <strong>Conectar um aparelho</strong>.
          </li>
          <li>Aponte a câmera para este código. Ele se renova sozinho.</li>
        </ol>
        <div class="ligacoes__acoes">
          <button
            appBotao
            type="button"
            variante="contorno"
            [disabled]="ocupado()"
            (click)="desligar(false)"
          >
            Cancelar
          </button>
        </div>
      }
      @case ('conectado') {
        <p class="ligacoes__estado" role="status">
          Ligações pelo CRM conectadas
          @if (estado().telefone) {
            (aparelho do número {{ telefone() }})
          }
          .
        </p>
        <div class="ligacoes__acoes">
          <button
            appBotao
            type="button"
            variante="contorno"
            [carregando]="ocupado()"
            (click)="desligar(true)"
          >
            Desconectar
          </button>
        </div>
      }
      @case ('erro') {
        <p class="ligacoes__erro" role="alert">
          {{ estado().motivo ?? 'O aparelho de ligações está desconectado.' }}
        </p>
        <div class="ligacoes__acoes">
          <button
            appBotao
            type="button"
            variante="invertido"
            [carregando]="ocupado()"
            (click)="ativar()"
          >
            Tentar de novo
          </button>
          <button
            appBotao
            type="button"
            variante="contorno"
            [disabled]="ocupado()"
            (click)="desligar(false)"
          >
            Desligar
          </button>
        </div>
      }
    }
  `,
})
export class LigacoesDoNumeroCartao {
  readonly numeroId = input.required<string>();
  /** O que a API informou junto do número; ausente = desligado. */
  readonly inicial = input<LigacoesDoNumero | undefined>(undefined);
  /** O número principal está conectado (condição para parear o segundo aparelho). */
  readonly numeroConectado = input(true);

  /** Avisa o pai quando "ativas" muda (para ele esconder a recusa automática). */
  readonly mudou = output<LigacoesDoNumero>();

  private readonly api = inject(CanaisApi);
  private readonly avisos = inject(AvisosService);
  private readonly confirmacao = inject(ConfirmacaoService);

  protected readonly iconePhone = LucidePhone;
  protected readonly estado = signal<LigacoesDoNumero>(SEM_LIGACOES);
  protected readonly ocupado = signal(false);
  protected readonly telefone = computed(() => formatarTelefone(this.estado().telefone ?? ''));

  protected readonly visao = computed<'desligado' | 'qr' | 'conectado' | 'erro'>(() => {
    const atual = this.estado();
    if (!atual.ativas) {
      return 'desligado';
    }
    switch (atual.estado) {
      case 'PAREANDO':
        return 'qr';
      case 'CONECTADO':
        return 'conectado';
      default:
        return 'erro';
    }
  });

  private temporizador: ReturnType<typeof setInterval> | undefined;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearInterval(this.temporizador));
    effect(() => {
      const inicial = this.inicial();
      untracked(() => this.aplicar(inicial ?? SEM_LIGACOES));
    });
  }

  protected async ativar(): Promise<void> {
    if (this.ocupado()) {
      return;
    }
    this.ocupado.set(true);
    try {
      this.aplicar(await this.api.parearLigacoes(this.numeroId()));
    } catch (falha) {
      this.avisos.erro(erroDaApi(falha));
    } finally {
      this.ocupado.set(false);
    }
  }

  protected desligar(conectado: boolean): void {
    const executar = async (): Promise<void> => {
      this.ocupado.set(true);
      try {
        this.aplicar(await this.api.desligarLigacoes(this.numeroId()));
      } finally {
        this.ocupado.set(false);
      }
    };
    if (!conectado) {
      void executar().catch((falha) => this.avisos.erro(erroDaApi(falha)));
      return;
    }
    void this.confirmacao.confirmar({
      titulo: 'Desconectar as ligações pelo CRM?',
      mensagem:
        'O CRM sai da lista de aparelhos conectados do celular e as ligações deste número voltam a tocar só nele. Para voltar, será preciso ler um QR novo.',
      confirmar: 'Desconectar',
      perigo: true,
      executar,
    });
  }

  private aplicar(estado: LigacoesDoNumero): void {
    const mudou = estado.ativas !== this.estado().ativas;
    this.estado.set(estado);
    if (mudou) {
      this.mudou.emit(estado);
    }
    const esperando = estado.ativas && estado.estado === 'PAREANDO';
    clearInterval(this.temporizador);
    this.temporizador = esperando
      ? setInterval(() => void this.atualizar(), INTERVALO_LIGACOES_MS)
      : undefined;
  }

  private async atualizar(): Promise<void> {
    try {
      this.aplicar(await this.api.estadoDasLigacoes(this.numeroId()));
    } catch {
      // tenta de novo no próximo intervalo
    }
  }
}
