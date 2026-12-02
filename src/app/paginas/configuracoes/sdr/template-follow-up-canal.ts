import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { LucideSave } from '@lucide/angular';
import { firstValueFrom } from 'rxjs';

import { type ErroApi, erroDaApi } from '../../../nucleo/api/erro-api';
import { AvisosService } from '../../../nucleo/avisos.service';
import { Botao } from '../../../ui/botao/botao';
import { CampoTexto } from '../../../ui/campo-texto/campo-texto';
import { type OpcaoSeletor, Seletor } from '../../../ui/seletor/seletor';
import { AtendimentoApi } from '../../atendimento/atendimento.api';
import { variaveisDesconhecidas } from '../atendimento/apresentacao';
import type { TemplateDoCanal } from '../canais/canais.modelos';
import { montarTemplateFollowUp } from './follow-up';
import { SdrConfigApi } from './sdr.api';
import type { CanalSdr, TemplateFollowUp } from './sdr.tipos';

const SEM_TEMPLATE = '';

/** `nome|idioma` identifica o template escolhido. */
export function chaveDoTemplate(nome: string, idioma: string): string {
  return `${nome}|${idioma}`;
}

/**
 * Template do follow-up de um canal WhatsApp oficial (R31.26): usado quando a janela de 24 h
 * está fechada. Escolhe entre os templates aprovados do canal (rota da W1) e preenche as
 * variáveis do corpo, que aceitam as mesmas `{{variáveis}}` do texto fixo. Salva sozinho.
 */
@Component({
  selector: 'app-template-follow-up-canal',
  imports: [Botao, CampoTexto, Seletor],
  template: `
    <div class="canal" [attr.data-teste]="'template-canal'">
      <h4 class="canal__titulo">{{ canal().nome }}</h4>
      @if (erroCarga(); as falha) {
        <p class="erro" role="alert">Não foi possível ler os templates. {{ falha.resumo }}</p>
      } @else if (carregando()) {
        <p class="texto" role="status">Carregando os templates…</p>
      } @else {
        <app-seletor
          [rotulo]="'Template fora da janela de 24 h em ' + canal().nome"
          [opcoes]="opcoes()"
          [valor]="escolhida()"
          (valorChange)="escolher($event)"
          dica="Só os templates aprovados aparecem. Sem template, o follow-up não é enviado depois de 24 h."
        />
        @if (escolhido(); as t) {
          <p class="corpo-template">{{ t.corpo.texto }}</p>
          @for (nome of t.corpo.variaveis; track nome; let i = $index) {
            <app-campo-texto
              [rotulo]="rotuloDaVariavel(nome)"
              [dica]="dicaDaVariavel"
              [valor]="valores()[i] ?? ''"
              [erro]="erroDaVariavel(i)"
              (valorChange)="mudarValor(i, $event ?? '')"
            />
          }
        }
        @if (erroSalvar(); as falha) {
          <p class="erro" role="alert">Não foi possível salvar. {{ falha.resumo }}</p>
        }
        <div class="rodape">
          <button
            appBotao
            type="button"
            variante="invertido"
            tamanho="sm"
            [icone]="iconeSalvar"
            [carregando]="salvando()"
            [disabled]="!podeSalvar()"
            (click)="salvar()"
          >
            Salvar template de {{ canal().nome }}
          </button>
        </div>
      }
    </div>
  `,
  styleUrl: './sdr-comum.scss',
  styles: `
    .canal {
      display: grid;
      gap: var(--esp-3);
      min-width: 0;
      padding: var(--esp-4);
      border: 1px solid var(--cor-borda);
      border-radius: var(--raio-md);
    }

    .canal__titulo {
      margin: 0;
      font: var(--fonte-rotulo);
    }

    .corpo-template {
      margin: 0;
      padding: var(--esp-3);
      border-radius: var(--raio-md);
      background: var(--cor-superficie-2);
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TemplateFollowUpCanal {
  readonly canal = input.required<CanalSdr>();
  /** Nomes das variáveis de texto conhecidas (`null` = não conferir). */
  readonly variaveisConhecidas = input<readonly string[] | null>(null);

  private readonly atendimento = inject(AtendimentoApi);
  private readonly api = inject(SdrConfigApi);
  private readonly avisos = inject(AvisosService);

  protected readonly iconeSalvar = LucideSave;
  protected readonly carregando = signal(true);
  protected readonly erroCarga = signal<ErroApi | null>(null);
  protected readonly erroSalvar = signal<ErroApi | null>(null);
  protected readonly salvando = signal(false);
  protected readonly templates = signal<readonly TemplateDoCanal[]>([]);
  protected readonly escolhida = signal<string>(SEM_TEMPLATE);
  protected readonly valores = signal<readonly string[]>([]);
  private readonly salvo = signal<TemplateFollowUp | null>(null);

  protected readonly opcoes = computed<readonly OpcaoSeletor<string>[]>(() => [
    { valor: SEM_TEMPLATE, rotulo: 'Sem template (não enviar depois de 24 h)' },
    ...this.templates().map((t) => ({
      valor: chaveDoTemplate(t.nome, t.idioma),
      rotulo: `${t.nome} (${t.idioma})`,
    })),
  ]);
  protected readonly escolhido = computed(
    () =>
      this.templates().find((t) => chaveDoTemplate(t.nome, t.idioma) === this.escolhida()) ?? null,
  );
  protected readonly podeSalvar = computed(() => {
    if (this.salvando()) {
      return false;
    }
    const t = this.escolhido();
    if (!t) {
      return this.salvo() !== null;
    }
    return t.corpo.variaveis.every((_, i) => this.erroDaVariavel(i) === null);
  });

  constructor() {
    queueMicrotask(() => void this.carregar());
  }

  protected async carregar(): Promise<void> {
    const canal = this.canal();
    this.erroCarga.set(null);
    this.carregando.set(true);
    try {
      const dados = await firstValueFrom(this.atendimento.templatesDoCanal(canal.canalId));
      const usaveis = dados.itens.filter((t) => t.usavel);
      const atual = canal.templateFollowUp ?? null;
      // O template salvo continua listado mesmo que tenha deixado de estar aprovado.
      const lista =
        atual && !usaveis.some((t) => t.nome === atual.nome && t.idioma === atual.idioma)
          ? [
              ...usaveis,
              ...dados.itens.filter((t) => t.nome === atual.nome && t.idioma === atual.idioma),
            ]
          : usaveis;
      this.templates.set(lista);
      this.salvo.set(atual);
      this.escolhida.set(atual ? chaveDoTemplate(atual.nome, atual.idioma) : SEM_TEMPLATE);
      this.valores.set([...(atual?.variaveis?.corpo ?? [])]);
    } catch (falha) {
      this.erroCarga.set(erroDaApi(falha));
    } finally {
      this.carregando.set(false);
    }
  }

  protected escolher(chave: string | null): void {
    this.escolhida.set(chave ?? SEM_TEMPLATE);
    const t = this.escolhido();
    this.valores.set(t ? t.corpo.variaveis.map(() => '') : []);
    this.erroSalvar.set(null);
  }

  protected mudarValor(i: number, valor: string | number | null): void {
    this.valores.update((lista) => {
      const nova = [...lista];
      nova[i] = String(valor);
      return nova;
    });
  }

  protected readonly dicaDaVariavel =
    'Pode usar variáveis como {{contato.primeiroNome}}, as mesmas das respostas rápidas.';

  protected rotuloDaVariavel(nome: string): string {
    return `Valor da variável {{${nome}}} do corpo`;
  }

  protected erroDaVariavel(i: number): string | null {
    const valor = (this.valores()[i] ?? '').trim();
    if (valor === '') {
      return 'Preencha o valor desta variável.';
    }
    const conhecidas = this.variaveisConhecidas();
    if (conhecidas !== null) {
      const desconhecidas = variaveisDesconhecidas(
        valor,
        conhecidas.map((nome) => ({ nome })),
      );
      if (desconhecidas.length > 0) {
        return `Variável desconhecida: ${desconhecidas.map((n) => `{{${n}}}`).join(', ')}.`;
      }
    }
    return null;
  }

  protected async salvar(): Promise<void> {
    if (!this.podeSalvar()) {
      return;
    }
    const t = this.escolhido();
    const corpo = t ? montarTemplateFollowUp(t.nome, t.idioma, this.valores()) : null;
    this.salvando.set(true);
    this.erroSalvar.set(null);
    try {
      await this.api.definirTemplateFollowUp(this.canal().canalId, corpo);
      this.salvo.set(corpo);
      this.avisos.sucesso(
        corpo
          ? `${this.canal().nome}: template do follow-up salvo.`
          : `${this.canal().nome}: template do follow-up removido.`,
      );
    } catch (falha) {
      this.erroSalvar.set(erroDaApi(falha));
    } finally {
      this.salvando.set(false);
    }
  }
}
