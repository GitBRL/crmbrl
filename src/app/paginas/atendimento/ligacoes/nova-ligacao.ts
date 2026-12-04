import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { LucideArrowLeft } from '@lucide/angular';

import { type ContatoEscolhido, EscolherContato } from '../../../layout/contato/escolher-contato';
import { BotaoLigar } from '../../../layout/ligacao/botao-ligar';
import { BotaoLigarTresc } from '../../../layout/tresc-plus/botao-ligar-tresc';
import { LigacaoService } from '../../../nucleo/ligacoes/ligacao.service';
import { TrescPlusService } from '../../../nucleo/tresc-plus/tresc-plus.service';
import { Botao } from '../../../ui/botao/botao';
import { Modal } from '../../../ui/modal/modal';
import { Seletor } from '../../../ui/seletor/seletor';

type Passo = 'contato' | 'meio';

/**
 * Janela **Nova ligação** (G13), aberta pelo botão do topo de Atendimento > Ligações. Passo 1:
 * escolher (ou criar) o contato, que precisa de telefone. Passo 2: os meios disponíveis lado a
 * lado, WhatsApp oficial (com a permissão do cliente, e a escolha do número quando há mais de um
 * canal) e 3C+. Ao iniciar a ligação a janela fecha e o painel de ligação existente assume.
 */
@Component({
  selector: 'app-nova-ligacao',
  imports: [Botao, BotaoLigar, BotaoLigarTresc, EscolherContato, Modal, Seletor],
  template: `
    <app-modal titulo="Nova ligação" [aberto]="true" (fechado)="fechado.emit()" largura="md">
      @if (passo() === 'contato') {
        <app-escolher-contato [(escolhido)]="escolhido" (contatoCriado)="aoCriar()">
          @if (escolhido(); as pessoa) {
            @if (!pessoa.telefone) {
              <p class="nova__erro" role="alert">
                {{ pessoa.nome }} não tem telefone. Cadastre um telefone no contato para ligar.
              </p>
            } @else {
              <p class="nova__texto">
                Escolhido: <strong>{{ pessoa.nome }}</strong>
              </p>
            }
          }
        </app-escolher-contato>
      } @else {
        <div class="nova">
          <p class="nova__texto">
            Ligar para <strong>{{ escolhido()?.nome }}</strong>
          </p>
          <div class="nova__meios">
            @if (temWhatsapp()) {
              <section class="nova__meio" aria-label="Ligar pelo WhatsApp">
                @if (canais().length > 1) {
                  <app-seletor
                    rotulo="Número da empresa"
                    [opcoes]="opcoesDeCanal()"
                    [(valor)]="canalId"
                  />
                }
                <app-botao-ligar
                  [contato]="contatoParaLigar()"
                  [canalId]="canalId()"
                  rotulo="Ligar pelo WhatsApp"
                  variante="invertido"
                  verPermissao
                  coluna
                />
              </section>
            }
            @if (tresc.disponivel()) {
              <section class="nova__meio" aria-label="Ligar pelo 3C+">
                <app-botao-ligar-tresc
                  [contatoId]="escolhido()?.id ?? null"
                  [telefone]="escolhido()?.telefone ?? null"
                  [nome]="escolhido()?.nome ?? null"
                  variante="invertido"
                  tamanho="md"
                />
              </section>
            }
          </div>
        </div>
      }
      <div modal-rodape>
        @if (passo() === 'meio') {
          <button
            appBotao
            type="button"
            variante="neutro"
            [icone]="icones.voltar"
            (click)="passo.set('contato')"
          >
            Voltar
          </button>
        }
        <button appBotao type="button" variante="contorno" (click)="fechado.emit()">
          Cancelar
        </button>
        @if (passo() === 'contato') {
          @if (seletor()?.criando()) {
            <button
              appBotao
              type="button"
              variante="invertido"
              [carregando]="seletor()?.criandoContato()"
              (click)="seletor()?.criarContato()"
            >
              Criar e continuar
            </button>
          } @else {
            <button
              appBotao
              type="button"
              variante="invertido"
              [disabled]="!podeContinuar()"
              (click)="continuar()"
            >
              Continuar
            </button>
          }
        }
      </div>
    </app-modal>
  `,
  styles: `
    .nova {
      display: grid;
      gap: var(--esp-3);
    }

    .nova__texto,
    .nova__erro {
      margin: 0;
      font: var(--fonte-corpo-sm);
      color: var(--cor-texto-suave);
    }

    .nova__erro {
      color: var(--cor-erro);
    }

    .nova__meios {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-4);
      align-items: flex-start;
    }

    .nova__meio {
      display: grid;
      flex: 1 1 14rem;
      gap: var(--esp-2);
      min-width: 0;
      padding: var(--esp-3);
      border: 1px solid var(--cor-borda);
      border-radius: var(--raio-md);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NovaLigacao {
  /** A janela fechou (cancelar, Esc ou ligação iniciada). */
  readonly fechado = output<void>();

  private readonly ligacoes = inject(LigacaoService);
  protected readonly tresc = inject(TrescPlusService);

  protected readonly icones = { voltar: LucideArrowLeft };
  protected readonly passo = signal<Passo>('contato');
  protected readonly escolhido = signal<ContatoEscolhido | null>(null);
  protected readonly canalId = signal<string | null>(null);
  protected readonly seletor = viewChild(EscolherContato);

  protected readonly canais = computed(() => this.ligacoes.canais() ?? []);
  protected readonly temWhatsapp = computed(
    () => this.ligacoes.usaAtendimento() && this.canais().length > 0,
  );
  protected readonly opcoesDeCanal = computed(() =>
    this.canais().map((canal) => ({ valor: canal.id, rotulo: canal.nome })),
  );
  protected readonly contatoParaLigar = computed(() => ({
    id: this.escolhido()?.id ?? '',
    nome: this.escolhido()?.nome ?? '',
    telefone: this.escolhido()?.telefone ?? null,
  }));
  protected readonly podeContinuar = computed(() => !!this.escolhido()?.telefone);

  constructor() {
    // Com mais de um canal, começa pelo primeiro (a pessoa pode trocar).
    effect(() => {
      const canais = this.canais();
      untracked(() => {
        if (!this.canalId() || !canais.some((c) => c.id === this.canalId())) {
          this.canalId.set(canais[0]?.id ?? null);
        }
      });
    });
    // Uma ligação que começa (por qualquer meio) fecha a janela: o painel de ligação assume.
    let ocupadoAntes = this.ligacoes.ocupado() || this.tresc.ocupado();
    effect(() => {
      const ocupado = this.ligacoes.ocupado() || this.tresc.ocupado();
      if (ocupado && !ocupadoAntes) {
        untracked(() => this.fechado.emit());
      }
      ocupadoAntes = ocupado;
    });
  }

  protected continuar(): void {
    if (this.podeContinuar()) {
      this.passo.set('meio');
    }
  }

  protected aoCriar(): void {
    this.continuar();
  }
}
