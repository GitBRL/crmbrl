import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { LucideSparkles } from '@lucide/angular';

import { podeProspectarComIa } from '../../nucleo/sessao/perfil';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { Botao, type VarianteBotao } from '../../ui/botao/botao';
import type { TamanhoControle } from '../../ui/tipos';
import { type ContatoParaProspeccao, JanelaProspeccaoContato } from './janela-prospeccao-contato';

/**
 * Botão "Prospectar com a IA" (R31.27) do detalhe do contato e do negócio. Só aparece para o
 * Admin e os líderes e para contato com telefone; abre a janela da prospecção individual.
 */
@Component({
  selector: 'app-botao-prospectar',
  imports: [Botao, JanelaProspeccaoContato],
  template: `
    @if (visivel()) {
      <button
        #gatilho
        appBotao
        type="button"
        [variante]="variante()"
        [tamanho]="tamanho()"
        [icone]="icones.ia"
        [attr.aria-label]="'Prospectar ' + contato().nome + ' com a IA'"
        (click)="janela.set(true)"
      >
        Prospectar com a IA
      </button>
      @if (janela()) {
        <app-janela-prospeccao-contato [contato]="contato()" (fechado)="fechar()" />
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
export class BotaoProspectar {
  readonly contato = input.required<ContatoParaProspeccao>();
  readonly variante = input<VarianteBotao>('contorno');
  readonly tamanho = input<TamanhoControle>('md');

  private readonly sessao = inject(SessaoService);
  protected readonly icones = { ia: LucideSparkles };
  protected readonly janela = signal(false);
  private readonly gatilho = viewChild('gatilho', { read: ElementRef<HTMLButtonElement> });

  protected readonly visivel = computed(
    () => this.sessao.permite(podeProspectarComIa) && !!this.contato().telefone,
  );

  protected fechar(): void {
    this.janela.set(false);
    // O foco volta ao botão que abriu a janela (teclado e leitor de tela).
    setTimeout(() => this.gatilho()?.nativeElement.focus());
  }
}
