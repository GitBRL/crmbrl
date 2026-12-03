import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  model,
  signal,
  untracked,
} from '@angular/core';

import { type ErroApi, erroDaApi } from '../../nucleo/api/erro-api';
import { AreaTexto } from '../../ui/area-texto/area-texto';
import { Botao } from '../../ui/botao/botao';
import { CampoTexto } from '../../ui/campo-texto/campo-texto';
import { type OpcaoSeletor, Seletor } from '../../ui/seletor/seletor';
import type { TemplateDoCanal } from '../configuracoes/canais/canais.modelos';
import { montarTemplateFollowUp } from '../configuracoes/sdr/follow-up';
import { ProspeccaoApi } from './prospeccao.api';
import {
  type CanalDeProspeccao,
  MAX_OBJETIVO,
  MIN_OBJETIVO,
  SUGESTOES_OBJETIVO,
  type TemplateProspeccao,
} from './prospeccao.tipos';

/** Erro do objetivo (10 a 600 caracteres), ou `null`. */
export function erroDoObjetivo(objetivo: string): string | null {
  const tamanho = objetivo.trim().length;
  if (tamanho === 0) {
    return 'Escreva o objetivo da prospecção.';
  }
  if (tamanho < MIN_OBJETIVO) {
    return `Use pelo menos ${MIN_OBJETIVO} caracteres para a IA entender o objetivo.`;
  }
  if (tamanho > MAX_OBJETIVO) {
    return `Use no máximo ${MAX_OBJETIVO} caracteres.`;
  }
  return null;
}

/** `nome|idioma` identifica o template escolhido. */
function chaveDoTemplate(nome: string, idioma: string): string {
  return `${nome}|${idioma}`;
}

/** Texto do canal na lista: "WhatsApp Vendas · Oficial · restam 12 hoje". */
export function rotuloDoCanal(canal: CanalDeProspeccao): string {
  const oficial = canal.tipo === 'WHATSAPP_OFICIAL' ? ' · Oficial' : '';
  const restam = canal.restanteHoje === 1 ? 'resta 1 hoje' : `restam ${canal.restanteHoje} hoje`;
  return `${canal.nome}${oficial} · ${restam}`;
}

/**
 * Campos que a prospecção individual, a em lote e a nova prospecção têm em comum: canal (com o
 * quanto sobra do limite de hoje), objetivo (com três sugestões) e, no WhatsApp oficial, o
 * template aprovado com as variáveis do corpo (que aceitam `{{contato.primeiroNome}}` etc.). No
 * WhatsApp comum a IA escreve a abertura a partir do objetivo.
 */
@Component({
  selector: 'app-campos-prospeccao',
  imports: [AreaTexto, Botao, CampoTexto, Seletor],
  template: `
    @if (canais().length === 0) {
      <p class="campos__texto" role="status">Nenhum canal de WhatsApp com SDR automático.</p>
    } @else {
      <div class="campos">
        <app-seletor
          rotulo="Canal"
          placeholder="Escolha o canal"
          [opcoes]="opcoesCanal()"
          [valor]="canalId()"
          (valorChange)="mudarCanal($event)"
          [erro]="tentou() && !canalId() ? 'Escolha o canal.' : null"
          [dica]="dicaCanal()"
        />

        <div class="campos__objetivo">
          <app-area-texto
            rotulo="Objetivo da prospecção"
            [linhas]="3"
            [maximoCaracteres]="maximoObjetivo"
            [obrigatorio]="true"
            dica="A IA escreve a mensagem e conduz a conversa a partir disto."
            [erro]="tentou() ? erroObjetivo() : null"
            [(valor)]="objetivo"
          />
          <div class="campos__sugestoes" role="group" aria-label="Sugestões de objetivo">
            @for (sugestao of sugestoes; track sugestao) {
              <button
                appBotao
                type="button"
                variante="contorno"
                tamanho="sm"
                (click)="objetivo.set(sugestao)"
              >
                {{ sugestao }}
              </button>
            }
          </div>
        </div>

        @if (oficial()) {
          <div class="campos__template" data-teste="template-prospeccao">
            <p class="campos__texto">
              No WhatsApp oficial a primeira mensagem é um template aprovado. A IA assume quando o
              contato responder.
            </p>
            @if (erroCarga(); as falha) {
              <p class="campos__erro" role="alert">
                Não foi possível ler os templates. {{ falha.resumo }}
              </p>
            } @else if (carregando()) {
              <p class="campos__texto" role="status">Carregando os templates…</p>
            } @else {
              <app-seletor
                rotulo="Template da primeira mensagem"
                placeholder="Escolha um template aprovado"
                [opcoes]="opcoesTemplate()"
                [valor]="escolhida()"
                (valorChange)="escolherTemplate($event)"
                [erro]="tentou() && !escolhida() ? 'Escolha o template.' : null"
                dica="Só os templates aprovados aparecem."
              />
              @if (escolhido(); as t) {
                <p class="campos__corpo">{{ t.corpo.texto }}</p>
                @for (nome of t.corpo.variaveis; track nome; let i = $index) {
                  <app-campo-texto
                    [rotulo]="rotuloDaVariavel(nome)"
                    [dica]="dicaDaVariavel"
                    [obrigatorio]="true"
                    [valor]="valores()[i] ?? ''"
                    [erro]="
                      tentou() && !(valores()[i] ?? '').trim() ? 'Preencha esta variável.' : null
                    "
                    (valorChange)="mudarValor(i, $event)"
                  />
                }
              }
            }
          </div>
        }
      </div>
    }
  `,
  styles: `
    :host {
      display: block;
      min-width: 0;
    }

    .campos,
    .campos__template,
    .campos__objetivo {
      display: grid;
      gap: var(--esp-3);
      min-width: 0;
    }

    .campos__sugestoes {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-2);
    }

    .campos__texto {
      margin: 0;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .campos__erro {
      margin: 0;
      color: var(--cor-erro);
      font: var(--fonte-corpo-sm);
    }

    .campos__corpo {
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
export class CamposProspeccao {
  readonly canais = input.required<readonly CanalDeProspeccao[]>();
  /** Mostra os erros dos campos (depois da primeira tentativa de enviar). */
  readonly tentou = input(false);

  readonly canalId = model<string | null>(null);
  readonly objetivo = model('');
  /** `null` enquanto o canal não é oficial ou o template não está completo. */
  readonly template = model<TemplateProspeccao | null>(null);

  private readonly api = inject(ProspeccaoApi);

  protected readonly maximoObjetivo = MAX_OBJETIVO;
  protected readonly sugestoes = SUGESTOES_OBJETIVO;
  protected readonly carregando = signal(false);
  protected readonly erroCarga = signal<ErroApi | null>(null);
  protected readonly templates = signal<readonly TemplateDoCanal[]>([]);
  protected readonly escolhida = signal<string | null>(null);
  protected readonly valores = signal<readonly string[]>([]);

  protected readonly canal = computed(
    () => this.canais().find((c) => c.id === this.canalId()) ?? null,
  );
  protected readonly oficial = computed(() => this.canal()?.tipo === 'WHATSAPP_OFICIAL');
  protected readonly opcoesCanal = computed<readonly OpcaoSeletor<string>[]>(() =>
    this.canais().map((c) => ({ valor: c.id, rotulo: rotuloDoCanal(c) })),
  );
  protected readonly dicaCanal = computed(() => {
    const canal = this.canal();
    if (!canal) {
      return 'Só aparecem canais de WhatsApp conectados, com o SDR em modo automático.';
    }
    return canal.restanteHoje <= 0
      ? 'O limite de hoje neste canal acabou: a IA envia quando o limite renovar.'
      : `Limite diário do canal: ${canal.limiteDiario}. Ainda cabem ${canal.restanteHoje} hoje.`;
  });
  protected readonly erroObjetivo = computed(() => erroDoObjetivo(this.objetivo()));
  protected readonly opcoesTemplate = computed<readonly OpcaoSeletor<string>[]>(() =>
    this.templates().map((t) => ({
      valor: chaveDoTemplate(t.nome, t.idioma),
      rotulo: `${t.nome} (${t.idioma})`,
    })),
  );
  protected readonly escolhido = computed(
    () =>
      this.templates().find((t) => chaveDoTemplate(t.nome, t.idioma) === this.escolhida()) ?? null,
  );

  constructor() {
    // Um canal só: já vem escolhido.
    effect(() => {
      const canais = this.canais();
      untracked(() => {
        if (canais.length === 1 && this.canalId() === null) {
          this.canalId.set(canais[0].id);
        }
      });
    });
    // O canal oficial busca os templates aprovados; outro canal limpa o template.
    effect(() => {
      const canal = this.canal();
      untracked(() => {
        this.escolhida.set(null);
        this.valores.set([]);
        this.template.set(null);
        this.templates.set([]);
        this.erroCarga.set(null);
        if (canal?.tipo === 'WHATSAPP_OFICIAL') {
          void this.carregarTemplates(canal.id);
        }
      });
    });
  }

  private async carregarTemplates(canalId: string): Promise<void> {
    this.carregando.set(true);
    try {
      const dados = await this.api.templatesDoCanal(canalId);
      if (this.canalId() === canalId) {
        this.templates.set(dados.itens.filter((t) => t.usavel));
      }
    } catch (falha) {
      this.erroCarga.set(erroDaApi(falha));
    } finally {
      this.carregando.set(false);
    }
  }

  protected readonly dicaDaVariavel =
    'Pode usar variáveis do contato, como {{contato.primeiroNome}}.';

  protected rotuloDaVariavel(nome: string): string {
    return `Valor da variável {{${nome}}} do corpo`;
  }

  protected mudarCanal(id: string | null): void {
    this.canalId.set(id);
  }

  protected escolherTemplate(chave: string | null): void {
    this.escolhida.set(chave);
    const t = this.escolhido();
    this.valores.set(t ? t.corpo.variaveis.map(() => '') : []);
    this.emitir();
  }

  protected mudarValor(indice: number, valor: string | number | null): void {
    this.valores.update((lista) => lista.map((v, i) => (i === indice ? String(valor ?? '') : v)));
    this.emitir();
  }

  private emitir(): void {
    const t = this.escolhido();
    const completo = !!t && this.valores().every((v) => v.trim() !== '');
    this.template.set(completo ? montarTemplateFollowUp(t.nome, t.idioma, this.valores()) : null);
  }
}
