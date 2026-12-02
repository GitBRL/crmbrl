import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LucideSend } from '@lucide/angular';
import { firstValueFrom } from 'rxjs';

import { type ErroApi, erroDaApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { podeGerenciarCanais } from '../../nucleo/sessao/perfil';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { AtendimentoApi } from '../../paginas/atendimento/atendimento.api';
import type {
  CanalDoAtendimento,
  EnvioDeTemplate,
} from '../../paginas/atendimento/atendimento.tipos';
import { SeletorTemplate } from '../../paginas/atendimento/seletor-template';
import { AreaTexto } from '../../ui/area-texto/area-texto';
import { Botao } from '../../ui/botao/botao';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { EstadoVazio } from '../../ui/estado-vazio/estado-vazio';
import { Modal } from '../../ui/modal/modal';
import { Selo } from '../../ui/selo/selo';
import { Seletor } from '../../ui/seletor/seletor';

export interface ContatoParaWhatsapp {
  readonly id: string;
  readonly nome: string;
  /** `null`: o contato não tem telefone. `undefined`: não se sabe (a API confere). */
  readonly telefone?: string | null;
}

export const MAXIMO_MENSAGEM_WHATSAPP = 4096;

/**
 * Janela "Conversar pelo WhatsApp" (R12.16): escolhe o canal (WhatsApp ou WhatsApp oficial,
 * ativos e disponíveis) e manda a primeira mensagem, que abre a conversa no Atendimento. No
 * WhatsApp comum é um texto; no oficial, um template aprovado com as variáveis. Os erros da API
 * aparecem na janela, sem perder o que foi digitado.
 */
@Component({
  selector: 'app-nova-conversa-whatsapp',
  imports: [
    AreaTexto,
    Botao,
    Esqueleto,
    EstadoVazio,
    Modal,
    RouterLink,
    Selo,
    Seletor,
    SeletorTemplate,
  ],
  template: `
    <app-modal
      [titulo]="'Conversar pelo WhatsApp com ' + contato().nome"
      [aberto]="true"
      (fechado)="fechado.emit()"
      largura="md"
    >
      @if (erroCanais(); as erro) {
        <app-estado-vazio
          compacto
          variante="erro"
          [falha]="erro"
          titulo="Não conseguimos carregar os canais"
          [texto]="erro.resumo"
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
          titulo="Nenhum WhatsApp conectado"
          texto="Não há número de WhatsApp ativo e conectado para enviar mensagens agora."
        >
          @if (podeConfigurar()) {
            <a appBotao variante="contorno" tamanho="sm" routerLink="/configuracoes/canais">
              Abrir Configurações > Canais
            </a>
          }
        </app-estado-vazio>
      } @else {
        <div class="nova">
          @if (canais()!.length > 1) {
            <app-seletor rotulo="Número da empresa" [opcoes]="opcoes()" [(valor)]="canalId" />
          } @else {
            <p class="nova__canal">
              Por <strong>{{ canais()![0].nome }}</strong>
            </p>
          }
          @if (oficial()) {
            <app-selo variante="menta" tamanho="sm">Oficial</app-selo>
          }

          @if (oficial()) {
            <p class="nova__texto">
              No WhatsApp oficial a primeira mensagem é um template aprovado pela Meta. Escolha um e
              preencha as variáveis.
            </p>
            <app-seletor-template
              [canalId]="canalId()"
              [envio]="enviarTemplate"
              (concluido)="aoConcluir()"
            />
          } @else if (canalId()) {
            <form class="nova__form" novalidate (submit)="$event.preventDefault(); enviarTexto()">
              <app-area-texto
                rotulo="Mensagem"
                [linhas]="4"
                [maximoCaracteres]="maximo"
                [obrigatorio]="true"
                [erro]="tentou() && !texto().trim() ? 'Escreva a mensagem.' : null"
                [(valor)]="texto"
              />
              @if (erroEnvio(); as erro) {
                <p class="nova__erro" role="alert">{{ erro }}</p>
              }
            </form>
          }
          @if (oficial() && erroEnvio(); as erro) {
            <p class="nova__erro" role="alert">{{ erro }}</p>
          }
        </div>
      }
      <div modal-rodape>
        <button appBotao type="button" variante="contorno" (click)="fechado.emit()">
          Cancelar
        </button>
        @if (canalId() && !oficial()) {
          <button
            appBotao
            type="button"
            variante="invertido"
            [icone]="icones.enviar"
            [carregando]="enviando()"
            (click)="enviarTexto()"
          >
            Enviar
          </button>
        }
      </div>
    </app-modal>
  `,
  styles: `
    .nova {
      display: grid;
      gap: var(--esp-3);
    }

    .nova__canal,
    .nova__texto {
      margin: 0;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .nova__form {
      display: grid;
      gap: var(--esp-3);
    }

    .nova__erro {
      margin: 0;
      color: var(--cor-erro);
      font: var(--fonte-corpo-sm);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NovaConversaWhatsapp {
  readonly contato = input.required<ContatoParaWhatsapp>();
  /** A janela fechou (cancelar, Esc ou depois de enviar). */
  readonly fechado = output<void>();

  private readonly api = inject(AtendimentoApi);
  private readonly avisos = inject(AvisosService);
  private readonly router = inject(Router);
  private readonly sessao = inject(SessaoService);

  protected readonly icones = { enviar: LucideSend };
  protected readonly maximo = MAXIMO_MENSAGEM_WHATSAPP;
  protected readonly canais = signal<readonly CanalDoAtendimento[] | null>(null);
  protected readonly erroCanais = signal<ErroApi | null>(null);
  protected readonly canalId = signal<string | null>(null);
  protected readonly texto = signal('');
  protected readonly tentou = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erroEnvio = signal<string | null>(null);

  protected readonly podeConfigurar = computed(() => this.sessao.permite(podeGerenciarCanais));
  protected readonly opcoes = computed(() =>
    (this.canais() ?? []).map((canal) => ({
      valor: canal.id,
      rotulo: canal.tipo === 'WHATSAPP_OFICIAL' ? `${canal.nome} · Oficial` : canal.nome,
    })),
  );
  protected readonly oficial = computed(
    () => this.canais()?.find((canal) => canal.id === this.canalId())?.tipo === 'WHATSAPP_OFICIAL',
  );

  constructor() {
    void this.carregar();
  }

  protected async carregar(): Promise<void> {
    this.erroCanais.set(null);
    this.canais.set(null);
    try {
      const todos = await firstValueFrom(this.api.canais());
      const uteis = todos.filter(
        (canal) =>
          (canal.tipo === 'WHATSAPP' || canal.tipo === 'WHATSAPP_OFICIAL') &&
          canal.ativo &&
          canal.disponivel &&
          canal.conectado !== false,
      );
      this.canais.set(uteis);
      this.canalId.set(uteis.length === 1 ? uteis[0].id : null);
    } catch (falha) {
      this.erroCanais.set(erroDaApi(falha));
    }
  }

  protected async enviarTexto(): Promise<void> {
    const canalId = this.canalId();
    const texto = this.texto().trim();
    this.tentou.set(true);
    if (!canalId || !texto || this.enviando()) {
      return;
    }
    this.enviando.set(true);
    this.erroEnvio.set(null);
    try {
      await this.iniciar({ canalId, texto });
    } catch (falha) {
      this.erroEnvio.set(erroDaApi(falha).mensagem);
    } finally {
      this.enviando.set(false);
    }
  }

  /** Envio do template escolhido (o seletor mostra o erro, que sobe daqui). */
  protected readonly enviarTemplate = async (dados: {
    template: EnvioDeTemplate;
    arquivoId?: string;
  }): Promise<void> => {
    const canalId = this.canalId();
    if (!canalId) {
      return;
    }
    await this.iniciar({ canalId, ...dados });
  };

  protected aoConcluir(): void {
    // A navegação e o aviso já foram feitos em `iniciar`.
  }

  private async iniciar(
    dados: { canalId: string; texto?: string } & { template?: EnvioDeTemplate; arquivoId?: string },
  ): Promise<void> {
    const conversa = await this.api.iniciarConversa({ ...dados, contatoId: this.contato().id });
    this.fechado.emit();
    this.avisos.sucesso('Conversa aberta no Atendimento.', { chave: 'whatsapp-conversa' });
    await this.router.navigate(['/atendimento', conversa.id]);
  }
}
