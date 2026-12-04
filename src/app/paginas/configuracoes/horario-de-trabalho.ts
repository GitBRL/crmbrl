import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';

import { erroDaApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { Botao } from '../../ui/botao/botao';
import { EditorHorario } from './atendimento/editor-horario';
import { horarioComercial } from './atendimento/apresentacao';
import type { HorarioDeAtendimento } from './canais/canais.modelos';
import { ConfiguracoesApi } from './configuracoes.api';
import { erroDoHorarioProprio } from './sdr/follow-up';

/**
 * Horário de trabalho de uma pessoa (a agenda sombreia as horas fora dele; a Bee o usará para
 * oferecer horários). Carrega o horário em vigor, edita por dia e salva sozinho: o próprio
 * usuário (Meu perfil) ou o Admin (Usuários). "Voltar ao padrão" apaga o horário próprio
 * (segunda a sexta, das 8h às 18h, horário de Brasília).
 */
@Component({
  selector: 'app-horario-de-trabalho',
  imports: [Botao, EditorHorario],
  template: `
    @if (horario(); as atual) {
      <app-editor-horario [horario]="atual" (horarioChange)="mudar($event)" />
      @if (erro(); as mensagem) {
        <p class="horario__erro" role="alert">{{ mensagem }}</p>
      }
      <div class="horario__acoes">
        <button
          appBotao
          type="button"
          variante="invertido"
          [disabled]="!mudou()"
          [carregando]="salvando()"
          (click)="salvar()"
        >
          Salvar horário
        </button>
        <button
          appBotao
          type="button"
          variante="contorno"
          [disabled]="salvando() || (!definido() && !mudou())"
          (click)="voltarAoPadrao()"
        >
          Voltar ao padrão
        </button>
      </div>
    } @else if (falhou()) {
      <p class="horario__erro" role="alert">Não conseguimos carregar o horário de trabalho.</p>
    } @else {
      <p class="horario__carregando" role="status">Carregando o horário de trabalho…</p>
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--esp-4);
    }

    .horario__acoes {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-2);
    }

    .horario__erro {
      margin: 0;
      color: var(--cor-erro);
      font: var(--fonte-legenda-lg);
    }

    .horario__carregando {
      margin: 0;
      color: var(--cor-texto-suave);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HorarioDeTrabalho {
  private readonly api = inject(ConfiguracoesApi);
  private readonly avisos = inject(AvisosService);

  readonly usuarioId = input.required<string>();
  /**
   * O horário que a tela já tem (a sessão, a lista de usuários): dispensa o pedido. Sem ele, o
   * componente busca `GET /usuarios/:id`.
   */
  readonly inicial = input<{
    readonly horarioDeTrabalho?: HorarioDeAtendimento | null;
    readonly horarioDeTrabalhoDefinido?: boolean;
  } | null>(null);

  protected readonly horario = signal<HorarioDeAtendimento | null>(null);
  protected readonly definido = signal(false);
  protected readonly mudou = signal(false);
  protected readonly salvando = signal(false);
  protected readonly falhou = signal(false);
  protected readonly erro = signal<string | null>(null);

  constructor() {
    effect(() => {
      const id = this.usuarioId();
      const inicial = this.inicial();
      this.falhou.set(false);
      this.mudou.set(false);
      if (inicial) {
        this.horario.set(inicial.horarioDeTrabalho ?? horarioComercial());
        this.definido.set(inicial.horarioDeTrabalhoDefinido ?? false);
        return;
      }
      this.horario.set(null);
      void this.api
        .detalharUsuario(id)
        .then((usuario) => {
          if (id === this.usuarioId()) {
            this.horario.set(usuario.horarioDeTrabalho ?? horarioComercial());
            this.definido.set(usuario.horarioDeTrabalhoDefinido ?? false);
            this.mudou.set(false);
          }
        })
        .catch(() => this.falhou.set(true));
    });
  }

  protected mudar(horario: HorarioDeAtendimento): void {
    this.horario.set(horario);
    this.mudou.set(true);
    this.erro.set(
      erroDoHorarioProprio(horario)?.replace('para enviar o follow-up', 'para trabalhar') ?? null,
    );
  }

  protected async salvar(): Promise<void> {
    const atual = this.horario();
    if (!atual || this.salvando() || this.erro()) {
      return;
    }
    await this.gravar(atual, 'Horário de trabalho salvo.');
  }

  protected async voltarAoPadrao(): Promise<void> {
    await this.gravar(null, 'Horário de trabalho voltou ao padrão.');
  }

  private async gravar(horario: HorarioDeAtendimento | null, aviso: string): Promise<void> {
    this.salvando.set(true);
    try {
      const salvo = await this.api.definirHorarioDeTrabalho(this.usuarioId(), horario);
      this.horario.set(salvo.horarioDeTrabalho);
      this.definido.set(salvo.horarioDeTrabalhoDefinido);
      this.mudou.set(false);
      this.erro.set(null);
      this.avisos.sucesso(aviso);
    } catch (falha) {
      const resposta = erroDaApi(falha);
      this.erro.set(resposta.mensagemDoCampo('horarioDeTrabalho') ?? resposta.mensagem);
    } finally {
      this.salvando.set(false);
    }
  }
}
