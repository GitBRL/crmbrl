import {
  afterNextRender,
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { LucideMessageCircle } from '@lucide/angular';
import { firstValueFrom } from 'rxjs';

import { usuarioUsaAtendimento } from '../../nucleo/ligacoes/ligacao.service';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { AtendimentoApi } from '../../paginas/atendimento/atendimento.api';
import { Botao, type VarianteBotao } from '../../ui/botao/botao';
import { BotaoIcone } from '../../ui/botao-icone/botao-icone';
import type { TamanhoControle } from '../../ui/tipos';
import { type ContatoParaWhatsapp, NovaConversaWhatsapp } from './nova-conversa-whatsapp';

/**
 * Botão **WhatsApp** (fatia W1): conversa com o contato sem sair do CRM. Se o contato já tem
 * conversa em aberto no WhatsApp, leva até ela no Atendimento; senão abre a janela "Conversar
 * pelo WhatsApp". Some para quem não usa o Atendimento; sem telefone fica desabilitado (ou some,
 * nas listas e cartões, com `esconderSemTelefone`).
 */
@Component({
  selector: 'app-botao-whatsapp',
  imports: [Botao, BotaoIcone, NovaConversaWhatsapp],
  template: `
    @if (visivel()) {
      @if (!semBotao()) {
        @if (somenteIcone()) {
          <button
            #gatilho
            appBotaoIcone
            type="button"
            [variante]="variante()"
            [tamanho]="tamanho()"
            [icone]="icones.whatsapp"
            [rotulo]="rotuloAcessivel()"
            [disabled]="desabilitado()"
            (click)="clicar()"
          ></button>
        } @else {
          <button
            #gatilho
            appBotao
            type="button"
            [variante]="variante()"
            [tamanho]="tamanho()"
            [icone]="icones.whatsapp"
            [carregando]="buscando()"
            [disabled]="desabilitado()"
            [attr.aria-label]="rotuloAcessivel()"
            [attr.title]="semTelefone() ? 'Contato sem telefone' : null"
            (click)="clicar()"
          >
            {{ rotulo() }}
          </button>
        }
      }
      @if (janela()) {
        <app-nova-conversa-whatsapp [contato]="contato()" (fechado)="fecharJanela()" />
      }
    }
  `,
  styles: `
    :host {
      display: contents;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BotaoWhatsapp {
  readonly contato = input.required<ContatoParaWhatsapp>();
  readonly rotulo = input('WhatsApp');
  readonly variante = input<VarianteBotao>('contorno');
  readonly tamanho = input<TamanhoControle>('md');
  /** Só o ícone (cabeçalho apertado); o nome acessível continua completo. */
  readonly somenteIcone = input(false, { transform: booleanAttribute });
  /** Listas e cartões: sem telefone, o botão some em vez de ficar desabilitado. */
  readonly esconderSemTelefone = input(false, { transform: booleanAttribute });
  /** Sem botão visível: quem usa chama `iniciar()` (item de menu). */
  readonly semBotao = input(false, { transform: booleanAttribute });
  /** Com `semBotao`: já inicia o fluxo ao aparecer (o dono o tira da tela no `concluido`). */
  readonly iniciarAoMontar = input(false, { transform: booleanAttribute });
  /** O fluxo terminou (janela fechada ou navegação para a conversa), com `semBotao`. */
  readonly concluido = output<void>();

  private readonly api = inject(AtendimentoApi);
  private readonly router = inject(Router);
  private readonly sessao = inject(SessaoService);

  protected readonly icones = { whatsapp: LucideMessageCircle };
  protected readonly buscando = signal(false);
  protected readonly janela = signal(false);
  /** O botão que abriu a janela: recebe o foco de volta quando ela fecha. */
  private readonly gatilho = viewChild('gatilho', { read: ElementRef<HTMLButtonElement> });

  protected readonly semTelefone = computed(
    () => !this.contato().telefone && this.contato().telefone !== undefined,
  );
  protected readonly visivel = computed(
    () =>
      usuarioUsaAtendimento(this.sessao.usuario()) &&
      !(this.esconderSemTelefone() && this.semTelefone()),
  );
  protected readonly desabilitado = computed(() => this.semTelefone() || this.buscando());
  protected readonly rotuloAcessivel = computed(() => {
    const base = `Conversar pelo WhatsApp com ${this.contato().nome}`;
    return this.semTelefone() ? `${base} (contato sem telefone)` : base;
  });

  constructor() {
    afterNextRender(() => {
      if (this.iniciarAoMontar()) {
        void this.iniciar();
      }
    });
  }

  protected clicar(): void {
    void this.iniciar();
  }

  /** Vai para a conversa em aberto do contato ou abre a janela. */
  async iniciar(): Promise<void> {
    if (this.desabilitado() || this.janela()) {
      return;
    }
    this.buscando.set(true);
    let conversaId: string | null = null;
    try {
      const pagina = await firstValueFrom(
        this.api.conversas({
          escopo: 'TODAS',
          contatoId: this.contato().id,
          status: ['ABERTA', 'PENDENTE'],
          tipoCanal: ['WHATSAPP', 'WHATSAPP_OFICIAL'],
          porPagina: 1,
        }),
      );
      conversaId = pagina.itens[0]?.id ?? null;
    } catch {
      // Sem a busca, a janela segue: a API continua a conversa em aberto, se houver (R12.16).
    } finally {
      this.buscando.set(false);
    }
    if (conversaId) {
      await this.router.navigate(['/atendimento', conversaId]);
      this.concluido.emit();
    } else {
      this.janela.set(true);
    }
  }

  protected fecharJanela(): void {
    this.janela.set(false);
    this.concluido.emit();
    // Durante a busca o botão fica desabilitado e perde o foco; a janela devolveria o foco ao
    // corpo da página. Depois que ela sai da tela, o foco volta ao botão (teclado e leitor de tela).
    setTimeout(() => this.gatilho()?.nativeElement.focus());
  }
}
