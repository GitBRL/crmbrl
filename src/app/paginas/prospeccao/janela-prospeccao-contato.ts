import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { LucideSparkles } from '@lucide/angular';

import { type ErroApi, erroDaApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { formatarDataHora, formatarHora } from '../../nucleo/formatos';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { Botao } from '../../ui/botao/botao';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { EstadoVazio } from '../../ui/estado-vazio/estado-vazio';
import { Modal } from '../../ui/modal/modal';
import { CamposProspeccao, erroDoObjetivo } from './campos-prospeccao';
import { ProspeccaoApi } from './prospeccao.api';
import {
  type CanalDeProspeccao,
  type PreviaProspeccao,
  type RespostaProspeccaoContato,
  rotuloDoMotivo,
  type TemplateProspeccao,
} from './prospeccao.tipos';

export interface ContatoParaProspeccao {
  readonly id: string;
  readonly nome: string;
  /** `null`: sem telefone. `undefined`: não se sabe (a API confere). */
  readonly telefone?: string | null;
}

/** Quando o envio previsto cai: "às 14:30" se for hoje, senão "em 03/12/2026 14:30". */
export function quandoVaiEnviar(previstoPara: string, agora: Date = new Date()): string {
  const data = new Date(previstoPara);
  if (Number.isNaN(data.getTime())) {
    return '';
  }
  const mesmoDia = data.toDateString() === agora.toDateString();
  return mesmoDia ? `às ${formatarHora(data)}` : `em ${formatarDataHora(data)}`;
}

/**
 * Janela "Prospectar com a IA" de um contato (R31.27): canal, objetivo, template (no oficial) e
 * a elegibilidade do contato (prévia de 1: se não pode, mostra o motivo e desabilita). "Prospectar
 * agora" cria uma prospecção de 1 contato; a resposta diz se a IA já enviou ou quando vai enviar.
 */
@Component({
  selector: 'app-janela-prospeccao-contato',
  imports: [Botao, CamposProspeccao, Esqueleto, EstadoVazio, Modal, RouterLink],
  template: `
    <app-modal
      [titulo]="'Prospectar ' + contato().nome + ' com a IA'"
      [aberto]="true"
      (fechado)="fechado.emit()"
      largura="md"
    >
      @if (resultado(); as r) {
        <div class="resultado" role="status" data-teste="resultado-prospeccao">
          <p class="resultado__titulo">{{ mensagemDoResultado() }}</p>
          @if (r.item.conversaId; as conversaId) {
            <a
              appBotao
              variante="contorno"
              tamanho="sm"
              [routerLink]="['/atendimento', conversaId]"
            >
              Abrir a conversa
            </a>
          }
        </div>
      } @else if (erroCanais(); as falha) {
        <app-estado-vazio
          compacto
          variante="erro"
          [falha]="falha"
          titulo="Não conseguimos carregar os canais"
          [texto]="falha.resumo"
        >
          <button appBotao type="button" tamanho="sm" variante="contorno" (click)="carregar()">
            Tentar de novo
          </button>
        </app-estado-vazio>
      } @else if (canais() === null) {
        <p class="visualmente-oculto" role="status">Carregando os canais…</p>
        <app-esqueleto [linhas]="3" />
      } @else if (canais()!.length === 0) {
        <app-estado-vazio
          compacto
          titulo="Nenhum canal pode prospectar agora"
          texto="Precisa de um WhatsApp conectado (ou oficial sem erro), com o SDR em modo automático e a chave da IA configurada."
        />
      } @else {
        <div class="janela">
          <app-campos-prospeccao
            [canais]="canais()!"
            [tentou]="tentou()"
            [(canalId)]="canalId"
            [(objetivo)]="objetivo"
            [(template)]="template"
          />

          @if (verificando()) {
            <p class="janela__texto" role="status">Conferindo se o contato pode ser prospectado…</p>
          } @else if (previa(); as p) {
            @if (p.elegiveis === 0) {
              <div class="janela__bloqueio" role="alert" data-teste="contato-inelegivel">
                <strong>Este contato não pode ser prospectado agora.</strong>
                @for (motivo of motivos(); track motivo) {
                  <span>{{ motivo }}</span>
                }
              </div>
            } @else {
              <p class="janela__texto" role="status">Este contato pode ser prospectado.</p>
            }
          } @else if (erroPrevia(); as falha) {
            <p class="janela__erro" role="alert">
              Não foi possível conferir o contato. {{ falha.resumo }}
            </p>
          }

          @if (erroEnvio(); as texto) {
            <p class="janela__erro" role="alert">{{ texto }}</p>
          }
        </div>
      }
      <div modal-rodape>
        <button appBotao type="button" variante="contorno" (click)="fechado.emit()">
          {{ resultado() ? 'Fechar' : 'Cancelar' }}
        </button>
        @if (!resultado() && canais() !== null && canais()!.length > 0) {
          <button
            appBotao
            type="button"
            variante="invertido"
            [icone]="icones.ia"
            [carregando]="enviando()"
            [disabled]="!podeEnviar()"
            (click)="prospectar()"
          >
            Prospectar agora
          </button>
        }
      </div>
    </app-modal>
  `,
  styles: `
    .janela {
      display: grid;
      gap: var(--esp-4);
    }

    .janela__texto {
      margin: 0;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .janela__erro {
      margin: 0;
      color: var(--cor-erro);
      font: var(--fonte-corpo-sm);
    }

    .janela__bloqueio {
      display: grid;
      gap: var(--esp-1);
      padding: var(--esp-3);
      border: 1px solid var(--cor-borda-forte);
      border-radius: var(--raio-md);
      background: var(--cor-superficie-2);
      font: var(--fonte-corpo-sm);
    }

    .resultado {
      display: grid;
      justify-items: start;
      gap: var(--esp-3);
    }

    .resultado__titulo {
      margin: 0;
      font: var(--fonte-rotulo);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JanelaProspeccaoContato {
  readonly contato = input.required<ContatoParaProspeccao>();
  /** A janela fechou (cancelar, Esc ou "Fechar" depois do resultado). */
  readonly fechado = output<void>();

  private readonly api = inject(ProspeccaoApi);
  private readonly avisos = inject(AvisosService);
  protected readonly sessao = inject(SessaoService);

  protected readonly icones = { ia: LucideSparkles };
  protected readonly canais = signal<readonly CanalDeProspeccao[] | null>(null);
  protected readonly erroCanais = signal<ErroApi | null>(null);
  protected readonly canalId = signal<string | null>(null);
  protected readonly objetivo = signal('');
  protected readonly template = signal<TemplateProspeccao | null>(null);
  protected readonly tentou = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erroEnvio = signal<string | null>(null);
  protected readonly resultado = signal<RespostaProspeccaoContato | null>(null);

  protected readonly previa = signal<PreviaProspeccao | null>(null);
  protected readonly verificando = signal(false);
  protected readonly erroPrevia = signal<ErroApi | null>(null);

  protected readonly oficial = computed(
    () => this.canais()?.find((c) => c.id === this.canalId())?.tipo === 'WHATSAPP_OFICIAL',
  );
  protected readonly motivos = computed(() =>
    (this.previa()?.ignorados ?? []).map((i) => rotuloDoMotivo(i.motivo, i.rotulo)),
  );
  protected readonly podeEnviar = computed(
    () =>
      !this.enviando() &&
      !this.verificando() &&
      (this.previa() === null || this.previa()!.elegiveis > 0),
  );

  protected readonly mensagemDoResultado = computed(() => {
    const r = this.resultado();
    if (!r) {
      return '';
    }
    if (r.aviso) {
      return r.aviso;
    }
    switch (r.item.status) {
      case 'ENVIADO':
        return 'A IA enviou a mensagem.';
      case 'PENDENTE':
        return r.previstoPara
          ? `A IA vai enviar ${quandoVaiEnviar(r.previstoPara)}, quando o horário de envio e o limite do dia deixarem.`
          : 'A IA vai enviar a mensagem assim que o horário de envio e os limites deixarem.';
      case 'IGNORADO':
        return `A IA não enviou: ${rotuloDoMotivo(r.item.motivo, r.item.rotuloMotivo) || 'o contato não pode ser prospectado agora'}.`;
      case 'FALHOU':
        return `A IA não conseguiu enviar${r.item.motivo ? `: ${rotuloDoMotivo(r.item.motivo, r.item.rotuloMotivo)}` : ''}.`;
      default:
        return 'A prospecção foi cancelada.';
    }
  });

  constructor() {
    void this.carregar();
    // A elegibilidade (prévia de 1) é conferida ao escolher o canal.
    effect(() => {
      const canalId = this.canalId();
      untracked(() => {
        this.previa.set(null);
        this.erroPrevia.set(null);
        if (canalId) {
          void this.conferir(canalId);
        }
      });
    });
  }

  protected async carregar(): Promise<void> {
    this.erroCanais.set(null);
    this.canais.set(null);
    try {
      this.canais.set(await this.api.canais());
    } catch (falha) {
      this.erroCanais.set(erroDaApi(falha));
    }
  }

  private async conferir(canalId: string): Promise<void> {
    this.verificando.set(true);
    try {
      const previa = await this.api.previa({ canalId, contatoIds: [this.contato().id] });
      if (this.canalId() === canalId) {
        this.previa.set(previa);
      }
    } catch (falha) {
      this.erroPrevia.set(erroDaApi(falha));
    } finally {
      this.verificando.set(false);
    }
  }

  protected async prospectar(): Promise<void> {
    this.tentou.set(true);
    const canalId = this.canalId();
    const template = this.template();
    if (!canalId || erroDoObjetivo(this.objetivo()) || (this.oficial() && !template)) {
      return;
    }
    this.enviando.set(true);
    this.erroEnvio.set(null);
    try {
      const resposta = await this.api.prospectarContato({
        contatoId: this.contato().id,
        canalId,
        objetivo: this.objetivo().trim(),
        ...(this.oficial() && template ? { template } : {}),
      });
      this.resultado.set(resposta);
      this.avisos.sucesso(
        (resposta.enviada ?? resposta.item.status === 'ENVIADO')
          ? 'A IA enviou a mensagem.'
          : 'Prospecção criada: a IA vai enviar quando o horário e os limites deixarem.',
        { chave: 'prospeccao-contato' },
      );
    } catch (falha) {
      this.erroEnvio.set(erroDaApi(falha).mensagem);
    } finally {
      this.enviando.set(false);
    }
  }
}
