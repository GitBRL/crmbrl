import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  resource,
  signal,
  untracked,
} from '@angular/core';
import { LucideSparkles } from '@lucide/angular';
import { firstValueFrom } from 'rxjs';

import { type ErroApi, erroDaApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { formatarNumero } from '../../nucleo/formatos';
import { Botao } from '../../ui/botao/botao';
import { CampoTexto } from '../../ui/campo-texto/campo-texto';
import { ConstrutorSegmento } from '../../ui/construtor-segmento/construtor-segmento';
import { SEGMENTO_VAZIO, type Segmento } from '../../ui/construtor-segmento/segmento';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { EstadoVazio } from '../../ui/estado-vazio/estado-vazio';
import { Modal } from '../../ui/modal/modal';
import { problemasDoDia } from '../configuracoes/atendimento/apresentacao';
import { EditorHorario } from '../configuracoes/atendimento/editor-horario';
import { erroDeInteiro } from '../configuracoes/sdr/regras-sdr';
import type { HorarioDeAtendimento } from '../configuracoes/canais/canais.modelos';
import { ContatosApi } from '../contatos/contatos.api';
import { camposDoSegmento, segmentoParaApi } from '../disparos/conversao';
import { CamposProspeccao, erroDoObjetivo } from './campos-prospeccao';
import { ProspeccaoApi } from './prospeccao.api';
import {
  type CanalDeProspeccao,
  type DadosProspeccao,
  descreverDuracao,
  horarioDeEnvioPadrao,
  horarioTemDia,
  INTERVALO_MAXIMO_PADRAO,
  INTERVALO_MINIMO_PADRAO,
  INTERVALO_MINIMO_PERMITIDO,
  LIMITE_POR_DIA_PADRAO,
  MAX_CONTATOS,
  type PedidoPrevia,
  type PreviaProspeccao,
  type PublicoProspeccao,
  type ResumoProspeccao,
  rotuloDoMotivo,
  type TemplateProspeccao,
} from './prospeccao.tipos';

/** Erro do nome da prospecção, ou `null`. */
export function erroDoNome(nome: string): string | null {
  const tamanho = nome.trim().length;
  if (tamanho === 0) {
    return 'Dê um nome à prospecção, só para você achar depois.';
  }
  return tamanho > 120 ? 'Use no máximo 120 caracteres.' : null;
}

/** Erro do horário de envio (sem dia aberto ou com intervalos errados), ou `null`. */
export function erroDoHorario(horario: HorarioDeAtendimento): string | null {
  if (!horarioTemDia(horario)) {
    return 'Abra pelo menos um dia da semana para enviar.';
  }
  for (const intervalos of Object.values(horario.dias)) {
    const problema = problemasDoDia(intervalos ?? []);
    if (problema) {
      return problema;
    }
  }
  return null;
}

/**
 * Janela "Criar prospecção" em lote (R31.27). O público vem de fora, como lista de contatos
 * (`contatoIds`, selecionados na lista) ou, sem `contatoIds`, como **segmento** (o construtor dos
 * Disparos, usado na página Prospecção com IA). Tem nome, canal, objetivo, template (oficial),
 * limite por dia, intervalo entre envios, horário de envio e a **prévia** (elegíveis, ignorados
 * por motivo, amostra e estimativa de duração) antes de criar.
 */
@Component({
  selector: 'app-janela-prospeccao-lote',
  imports: [
    Botao,
    CamposProspeccao,
    CampoTexto,
    ConstrutorSegmento,
    EditorHorario,
    Esqueleto,
    EstadoVazio,
    Modal,
  ],
  template: `
    <app-modal
      [titulo]="
        porSegmento() ? 'Nova prospecção com a IA' : 'Prospectar ' + quantosRotulo() + ' com a IA'
      "
      [aberto]="true"
      (fechado)="fechado.emit()"
      largura="lg"
    >
      @if (erroCanais(); as falha) {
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
        <form class="lote" novalidate (submit)="$event.preventDefault(); criar()">
          <app-campo-texto
            rotulo="Nome da prospecção"
            [obrigatorio]="true"
            [maximoCaracteres]="120"
            placeholder="Convite para o evento de dezembro"
            [erro]="tentou() ? erroNome() : null"
            [(valor)]="nome"
          />

          <section class="lote__bloco" aria-labelledby="lote-publico">
            <h3 id="lote-publico" class="lote__titulo">Quem recebe</h3>
            @if (porSegmento()) {
              <p class="lote__texto">
                Todos os contatos que você vê e que atendem às condições. A conferência de quem pode
                ser prospectado vem na prévia.
              </p>
              <app-construtor-segmento
                [campos]="camposSegmento()"
                [valor]="segmento()"
                (valorChange)="mudarSegmento($event)"
              />
            } @else {
              <p class="lote__texto" data-teste="contatos-selecionados">
                {{ quantosRotulo() }} escolhido{{ contatoIds().length === 1 ? '' : 's' }} na lista.
              </p>
              @if (contatoIds().length > maximoContatos) {
                <p class="lote__erro" role="alert">
                  Escolha no máximo {{ maximoContatos }} contatos por prospecção.
                </p>
              }
            }
          </section>

          <app-campos-prospeccao
            [canais]="canais()!"
            [tentou]="tentou()"
            [canalId]="canalId()"
            (canalIdChange)="mudarCanal($event)"
            [(objetivo)]="objetivo"
            [(template)]="template"
          />

          <section class="lote__bloco" aria-labelledby="lote-limites">
            <h3 id="lote-limites" class="lote__titulo">Ritmo de envio</h3>
            <div class="lote__grade">
              <app-campo-texto
                rotulo="Limite por dia"
                tipo="number"
                [minimo]="1"
                [maximo]="500"
                dica="De 1 a 500 contatos por dia."
                [erro]="erroLimite()"
                [valor]="limite()"
                (valorChange)="mudarLimites(limite, $event)"
              />
              <app-campo-texto
                rotulo="Intervalo mínimo entre envios (segundos)"
                tipo="number"
                [minimo]="minimoPermitido"
                dica="No mínimo 30 segundos."
                [erro]="erroIntervaloMinimo()"
                [valor]="intervaloMinimo()"
                (valorChange)="mudarLimites(intervaloMinimo, $event)"
              />
              <app-campo-texto
                rotulo="Intervalo máximo entre envios (segundos)"
                tipo="number"
                [minimo]="minimoPermitido"
                dica="O intervalo de cada envio é sorteado entre o mínimo e o máximo."
                [erro]="erroIntervaloMaximo()"
                [valor]="intervaloMaximo()"
                (valorChange)="mudarLimites(intervaloMaximo, $event)"
              />
            </div>
            <fieldset class="lote__horario">
              <legend class="lote__legenda">Horário de envio</legend>
              <app-editor-horario [horario]="horario()" (horarioChange)="mudarHorario($event)" />
              @if (erroHorario(); as texto) {
                <p class="lote__erro" role="alert">{{ texto }}</p>
              }
            </fieldset>
          </section>

          <section class="lote__bloco" aria-labelledby="lote-previa" data-teste="previa-prospeccao">
            <h3 id="lote-previa" class="lote__titulo">Prévia</h3>
            @if (verificando()) {
              <p class="lote__texto" role="status">Conferindo os contatos…</p>
            } @else if (previa(); as p) {
              <div role="status">
                <p class="lote__resumo">
                  <strong>{{ formatarNumero(p.elegiveis) }}</strong> de
                  {{ formatarNumero(p.total) }}
                  {{ p.total === 1 ? 'contato pode' : 'contatos podem' }} ser prospectado{{
                    p.total === 1 ? '' : 's'
                  }}.
                </p>
                @if (p.ignorados.length > 0) {
                  <p class="lote__texto">Ignorados:</p>
                  <ul class="lote__lista">
                    @for (i of p.ignorados; track i.motivo) {
                      <li>{{ formatarNumero(i.total) }} · {{ rotulo(i.motivo, i.rotulo) }}</li>
                    }
                  </ul>
                }
                @if (p.estimativaMinutos !== null && p.elegiveis > 0) {
                  <p class="lote__texto">
                    Duração estimada: {{ duracao(p.estimativaMinutos) }}, pelos limites e pelo
                    horário.
                  </p>
                }
                @if (p.amostra.length > 0) {
                  <p class="lote__texto">Exemplos: {{ nomesDaAmostra() }}</p>
                }
              </div>
            } @else if (erroPrevia(); as falha) {
              <p class="lote__erro" role="alert">
                Não foi possível conferir o público. {{ falha.resumo }}
              </p>
            } @else {
              <p class="lote__texto">
                Escolha o canal e confira quem pode ser prospectado antes de criar.
              </p>
            }
            <div>
              <button
                appBotao
                type="button"
                variante="contorno"
                tamanho="sm"
                [carregando]="verificando()"
                [disabled]="!podeConferir()"
                (click)="conferir()"
              >
                {{ previa() ? 'Atualizar prévia' : 'Conferir prévia' }}
              </button>
            </div>
          </section>

          @if (erroEnvio(); as texto) {
            <p class="lote__erro" role="alert">{{ texto }}</p>
          }
        </form>
      }
      <div modal-rodape>
        <button appBotao type="button" variante="contorno" (click)="fechado.emit()">
          Cancelar
        </button>
        @if (canais() !== null && canais()!.length > 0) {
          <button
            appBotao
            type="button"
            variante="invertido"
            [icone]="icones.ia"
            [carregando]="enviando()"
            [disabled]="!podeCriar()"
            (click)="criar()"
          >
            Criar prospecção
          </button>
        }
      </div>
    </app-modal>
  `,
  styles: `
    .lote {
      display: grid;
      gap: var(--esp-5);
      min-width: 0;
    }

    .lote__bloco {
      display: grid;
      gap: var(--esp-3);
      min-width: 0;
    }

    .lote__titulo {
      margin: 0;
      font: var(--fonte-rotulo);
    }

    .lote__texto {
      margin: 0;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .lote__resumo {
      margin: 0 0 var(--esp-2);
    }

    .lote__lista {
      margin: 0 0 var(--esp-2);
      padding-inline-start: var(--esp-5);
      font: var(--fonte-corpo-sm);
    }

    .lote__erro {
      margin: 0;
      color: var(--cor-erro);
      font: var(--fonte-corpo-sm);
    }

    .lote__grade {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
      gap: var(--esp-3);
    }

    .lote__horario {
      display: grid;
      gap: var(--esp-3);
      min-width: 0;
      margin: 0;
      padding: 0;
      border: 0;
    }

    .lote__legenda {
      padding: 0;
      margin-bottom: var(--esp-2);
      font: var(--fonte-rotulo);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class JanelaProspeccaoLote {
  /** Contatos escolhidos na lista. Sem ele (`undefined`), o público é um segmento. */
  readonly contatoIds = input<readonly string[]>([]);
  readonly porSegmento = input(false, { transform: booleanAttribute });

  readonly fechado = output<void>();
  readonly criada = output<ResumoProspeccao>();

  private readonly api = inject(ProspeccaoApi);
  private readonly contatos = inject(ContatosApi);
  private readonly avisos = inject(AvisosService);

  protected readonly icones = { ia: LucideSparkles };
  protected readonly formatarNumero = formatarNumero;
  protected readonly maximoContatos = MAX_CONTATOS;
  protected readonly minimoPermitido = INTERVALO_MINIMO_PERMITIDO;

  protected readonly canais = signal<readonly CanalDeProspeccao[] | null>(null);
  protected readonly erroCanais = signal<ErroApi | null>(null);
  protected readonly canalId = signal<string | null>(null);
  protected readonly nome = signal('');
  protected readonly objetivo = signal('');
  protected readonly template = signal<TemplateProspeccao | null>(null);
  protected readonly limite = signal<string | number>(LIMITE_POR_DIA_PADRAO);
  protected readonly intervaloMinimo = signal<string | number>(INTERVALO_MINIMO_PADRAO);
  protected readonly intervaloMaximo = signal<string | number>(INTERVALO_MAXIMO_PADRAO);
  protected readonly horario = signal<HorarioDeAtendimento>(horarioDeEnvioPadrao());
  protected readonly segmento = signal<Segmento>(SEGMENTO_VAZIO);
  protected readonly tentou = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erroEnvio = signal<string | null>(null);

  protected readonly previa = signal<PreviaProspeccao | null>(null);
  protected readonly verificando = signal(false);
  protected readonly erroPrevia = signal<ErroApi | null>(null);

  // Só o público por segmento precisa das etiquetas e dos usuários (campos do construtor).
  private readonly etiquetas = resource({
    params: () => (this.porSegmento() ? true : undefined),
    loader: () => firstValueFrom(this.contatos.etiquetasDeContatos()),
  });
  private readonly usuarios = resource({
    params: () => (this.porSegmento() ? true : undefined),
    loader: () => firstValueFrom(this.contatos.usuariosAtivos()),
  });
  protected readonly camposSegmento = computed(() =>
    camposDoSegmento(
      (this.etiquetas.hasValue() ? this.etiquetas.value() : []).map((e) => e.etiqueta),
      this.usuarios.hasValue() ? this.usuarios.value() : [],
    ),
  );

  protected readonly oficial = computed(
    () => this.canais()?.find((c) => c.id === this.canalId())?.tipo === 'WHATSAPP_OFICIAL',
  );
  protected readonly quantosRotulo = computed(() => {
    const n = this.contatoIds().length;
    return `${formatarNumero(n)} ${n === 1 ? 'contato' : 'contatos'}`;
  });
  protected readonly nomesDaAmostra = computed(() =>
    (this.previa()?.amostra ?? []).map((c) => c.nome).join(', '),
  );

  protected readonly erroNome = computed(() => erroDoNome(this.nome()));
  protected readonly erroLimite = computed(() => erroDeInteiro(this.limite(), 1, 500));
  protected readonly erroIntervaloMinimo = computed(() =>
    erroDeInteiro(this.intervaloMinimo(), INTERVALO_MINIMO_PERMITIDO, 86_400),
  );
  protected readonly erroIntervaloMaximo = computed(() => {
    const erro = erroDeInteiro(this.intervaloMaximo(), INTERVALO_MINIMO_PERMITIDO, 86_400);
    if (erro) {
      return erro;
    }
    return !this.erroIntervaloMinimo() &&
      Number(this.intervaloMaximo()) < Number(this.intervaloMinimo())
      ? 'O máximo precisa ser maior ou igual ao mínimo.'
      : null;
  });
  protected readonly erroHorario = computed(() => erroDoHorario(this.horario()));
  protected readonly erroPublico = computed(() => {
    if (this.porSegmento()) {
      return null;
    }
    const n = this.contatoIds().length;
    return n === 0 || n > MAX_CONTATOS ? 'Escolha de 1 a 2.000 contatos.' : null;
  });
  protected readonly limitesValidos = computed(
    () =>
      !this.erroLimite() &&
      !this.erroIntervaloMinimo() &&
      !this.erroIntervaloMaximo() &&
      !this.erroHorario(),
  );
  protected readonly podeConferir = computed(
    () => !!this.canalId() && !this.verificando() && !this.erroPublico() && this.limitesValidos(),
  );
  protected readonly podeCriar = computed(() => {
    const p = this.previa();
    return !this.enviando() && !this.verificando() && p !== null && p.elegiveis > 0;
  });

  constructor() {
    void this.carregar();
    // Mudou qualquer coisa que muda o resultado: a prévia deixa de valer.
    effect(() => {
      this.canalId();
      this.limite();
      this.intervaloMinimo();
      this.intervaloMaximo();
      this.horario();
      this.segmento();
      this.contatoIds();
      untracked(() => {
        this.previa.set(null);
        this.erroPrevia.set(null);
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

  protected mudarCanal(id: string | null): void {
    this.canalId.set(id);
  }

  protected mudarLimites(
    campo: { set(valor: string | number): void },
    valor: string | number | null,
  ): void {
    campo.set(valor ?? '');
  }

  protected mudarHorario(horario: HorarioDeAtendimento): void {
    this.horario.set(horario);
  }

  protected mudarSegmento(segmento: Segmento): void {
    this.segmento.set(segmento);
  }

  protected rotulo(motivo: string, rotuloDaApi?: string): string {
    return rotuloDoMotivo(motivo, rotuloDaApi);
  }

  protected duracao(minutos: number | null): string {
    return descreverDuracao(minutos);
  }

  private publico(): PublicoProspeccao {
    return this.porSegmento()
      ? { segmento: segmentoParaApi(this.segmento()) }
      : { contatoIds: this.contatoIds() };
  }

  private limitesParaApi() {
    return {
      limitePorDia: Number(this.limite()),
      intervaloMinimoSegundos: Number(this.intervaloMinimo()),
      intervaloMaximoSegundos: Number(this.intervaloMaximo()),
      horarioEnvio: this.horario(),
    };
  }

  protected async conferir(): Promise<void> {
    const canalId = this.canalId();
    if (!canalId || !this.podeConferir()) {
      return;
    }
    this.verificando.set(true);
    this.erroPrevia.set(null);
    const pedido: PedidoPrevia = { canalId, ...this.publico(), ...this.limitesParaApi() };
    try {
      const previa = await this.api.previa(pedido);
      // Se algo mudou durante a conferência, o resultado já não vale.
      if (this.canalId() === canalId) {
        this.previa.set(previa);
      }
    } catch (falha) {
      this.erroPrevia.set(erroDaApi(falha));
    } finally {
      this.verificando.set(false);
    }
  }

  protected async criar(): Promise<void> {
    this.tentou.set(true);
    const canalId = this.canalId();
    const template = this.template();
    if (
      !canalId ||
      this.erroNome() ||
      erroDoObjetivo(this.objetivo()) ||
      this.erroPublico() ||
      !this.limitesValidos() ||
      (this.oficial() && !template) ||
      !this.podeCriar()
    ) {
      return;
    }
    this.enviando.set(true);
    this.erroEnvio.set(null);
    const dados: DadosProspeccao = {
      nome: this.nome().trim(),
      canalId,
      objetivo: this.objetivo().trim(),
      modoAbertura: this.oficial() ? 'TEMPLATE' : 'IA',
      ...(this.oficial() && template ? { template } : {}),
      ...this.publico(),
      ...this.limitesParaApi(),
    };
    try {
      const resumo = await this.api.criar(dados);
      this.avisos.sucesso(`Prospecção “${resumo.nome ?? dados.nome}” criada.`, {
        chave: 'prospeccao-criada',
      });
      this.criada.emit(resumo);
    } catch (falha) {
      this.erroEnvio.set(erroDaApi(falha).mensagem);
    } finally {
      this.enviando.set(false);
    }
  }
}
