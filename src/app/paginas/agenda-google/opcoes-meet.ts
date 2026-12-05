import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { CaixaSelecao } from '../../ui/caixa-selecao/caixa-selecao';
import { Dica } from '../../ui/dica/dica';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { AgendaGoogleService } from './agenda-google.service';

/**
 * Opções do Google Meet de uma reunião (G11): "Gerar link do Google Meet" e "Convidar o contato
 * por e-mail". `null` num dos valores = "o padrão" (Meet ligado quando a agenda do responsável
 * está conectada; convite desligado), e o formulário não manda o campo.
 *
 * Quando o responsável é a própria pessoa, confere a conexão dela: sem agenda conectada as caixas
 * ficam desligadas e uma dica leva ao Meu perfil. Para outro responsável a tela não sabe se a
 * agenda dele está conectada: as caixas ficam livres e a dica avisa que valem só se estiver.
 */
@Component({
  selector: 'app-opcoes-meet',
  imports: [CaixaSelecao, Dica, RouterLink],
  template: `
    <fieldset class="meet" data-teste="opcoes-meet">
      <legend class="meet__titulo">
        Google Meet
        <app-dica
          rotulo="Como funciona o Google Meet na reunião"
          texto="Com a agenda do Google conectada, a reunião vai para a agenda do responsável com um link do Meet. O convite por e-mail é enviado pelo Google ao contato, se ele tiver e-mail."
        />
      </legend>
      @if (dica(); as texto) {
        <p class="meet__dica" data-teste="dica-meet">
          {{ texto }}
          @if (sugerirPerfil()) {
            <a routerLink="/configuracoes/perfil">Conectar em Meu perfil</a>
          }
        </p>
      }
      <app-caixa-selecao
        rotulo="Gerar link do Google Meet"
        [desabilitado]="!habilitado()"
        [valor]="gerarEfetivo()"
        (valorChange)="gerarMeet.set($event)"
      />
      <app-caixa-selecao
        rotulo="Convidar o contato por e-mail"
        dica="O Google avisa o contato, se ele tiver e-mail."
        [desabilitado]="!habilitado()"
        [valor]="convidarEfetivo()"
        (valorChange)="convidarContato.set($event)"
      />
    </fieldset>
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .meet {
      display: grid;
      gap: var(--esp-1);
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }

    .meet__titulo {
      display: inline-flex;
      align-items: center;
      gap: var(--esp-1);
      padding: 0;
      font: var(--fonte-rotulo);
    }

    .meet__dica {
      margin: 0;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .meet__dica a {
      color: inherit;
      font-weight: 600;
      text-decoration: underline;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OpcoesMeet {
  private readonly google = inject(AgendaGoogleService);
  private readonly sessao = inject(SessaoService);

  /** Responsável da reunião; `null` ou a própria pessoa = confere a conexão dela. */
  readonly responsavelId = input<string | null>(null);
  /** `null` = o padrão. */
  readonly gerarMeet = model<boolean | null>(null);
  readonly convidarContato = model<boolean | null>(null);

  private readonly ehEu = computed(() => {
    const id = this.responsavelId();
    return !id || id === this.sessao.usuario()?.id;
  });
  protected readonly semApp = computed(() => this.google.conexao()?.appConfigurado === false);
  private readonly conectada = this.google.pronta;
  /**
   * Outro responsável: confere a lista de quem tem a agenda conectada. Se a lista não carregou,
   * as caixas ficam livres e a API decide.
   */
  private readonly responsavelConectado = computed(() => {
    const lista = this.google.conectados();
    const id = this.responsavelId();
    return lista && id ? lista.has(id) : null;
  });
  protected readonly habilitado = computed(() =>
    this.ehEu() ? this.conectada() : this.responsavelConectado() !== false,
  );
  protected readonly gerarEfetivo = computed(() => this.gerarMeet() ?? this.habilitado());
  protected readonly convidarEfetivo = computed(() => this.convidarContato() ?? false);
  protected readonly sugerirPerfil = computed(
    () => this.ehEu() && !this.conectada() && !this.semApp() && !!this.google.conexao(),
  );
  protected readonly dica = computed<string | null>(() => {
    if (!this.ehEu()) {
      return this.responsavelConectado() === false
        ? 'O responsável ainda não conectou a agenda do Google: a reunião não terá link do Meet.'
        : this.responsavelConectado() === null
          ? 'Vale se o responsável tiver a agenda do Google conectada.'
          : null;
    }
    if (this.google.carregando() && !this.google.conexao()) {
      return null;
    }
    const conexao = this.google.conexao();
    if (!conexao) {
      return this.google.erro() ? 'Não deu para conferir a sua agenda do Google agora.' : null;
    }
    if (!conexao.appConfigurado) {
      return 'O Admin ainda não cadastrou o app do Google, então a reunião não vai para a agenda.';
    }
    if (conexao.estado === 'RECONECTAR') {
      return 'O Google pediu para você entrar de novo.';
    }
    if (!conexao.conectada) {
      return 'Conecte a sua agenda do Google para gerar o link do Meet.';
    }
    return null;
  });

  constructor() {
    void this.google.garantir();
    effect(() => {
      if (!this.ehEu()) {
        void this.google.garantirConectados();
      }
    });
  }
}
