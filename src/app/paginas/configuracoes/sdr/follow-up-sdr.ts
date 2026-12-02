import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  inject,
  signal,
} from '@angular/core';
import {
  LucideArrowDown,
  LucideArrowUp,
  LucidePlus,
  LucideRefreshCw,
  LucideSave,
  LucideTrash2,
  LucideUndo2,
} from '@lucide/angular';

import { type ErroApi, erroDaApi } from '../../../nucleo/api/erro-api';
import { AvisosService } from '../../../nucleo/avisos.service';
import { Alternador } from '../../../ui/alternador/alternador';
import { AreaTexto } from '../../../ui/area-texto/area-texto';
import { Botao } from '../../../ui/botao/botao';
import { CampoTexto } from '../../../ui/campo-texto/campo-texto';
import { Cartao } from '../../../ui/cartao/cartao';
import { Esqueleto } from '../../../ui/esqueleto/esqueleto';
import { EstadoVazio } from '../../../ui/estado-vazio/estado-vazio';
import { GrupoOpcoes, type OpcaoGrupo } from '../../../ui/grupo-opcoes/grupo-opcoes';
import { type OpcaoSeletor, Seletor } from '../../../ui/seletor/seletor';
import { AtendimentoConfigApi } from '../atendimento/atendimento.api';
import type { Variavel } from '../atendimento/atendimento.modelos';
import { aplicarExemplos, type UnidadeDeTempo } from '../atendimento/apresentacao';
import { EditorHorario } from '../atendimento/editor-horario';
import type { HorarioDeAtendimento } from '../canais/canais.modelos';
import {
  ACOES_AO_TERMINAR,
  ehCanalOficial,
  erroDaEspera,
  erroDoHorarioProprio,
  erroDoTextoDaTentativa,
  errosDoRascunho,
  LIMITES_FOLLOW_UP,
  montarFollowUp,
  mudouFollowUp,
  quandoDaTentativa,
  type RascunhoFollowUp,
  rascunhoDoFollowUp,
  tentativaEditavel,
  type TentativaEditavel,
} from './follow-up';
import { SdrConfigApi } from './sdr.api';
import {
  type AcaoAoTerminar,
  type CanalSdr,
  type ConfiguracaoSdr,
  EXPLICACAO_AO_TERMINAR,
  type ModoTentativa,
  ROTULO_ACAO_AO_TERMINAR,
  type TipoHorarioFollowUp,
} from './sdr.tipos';
import { TemplateFollowUpCanal } from './template-follow-up-canal';

const UNIDADES: readonly OpcaoSeletor<UnidadeDeTempo>[] = [
  { valor: 'minutos', rotulo: 'minutos' },
  { valor: 'horas', rotulo: 'horas' },
  { valor: 'dias', rotulo: 'dias' },
];

const MODOS: readonly OpcaoGrupo<ModoTentativa>[] = [
  { valor: 'IA', rotulo: 'A IA escreve' },
  { valor: 'TEXTO', rotulo: 'Texto fixo' },
];

const HORARIOS: readonly OpcaoGrupo<TipoHorarioFollowUp>[] = [
  { valor: 'QUALQUER', rotulo: 'Qualquer hora', dica: 'Envia assim que a espera acaba.' },
  {
    valor: 'CANAL',
    rotulo: 'Horário do canal',
    dica: 'Usa o horário de atendimento de cada canal; canal sem horário envia a qualquer hora.',
  },
  { valor: 'PROPRIO', rotulo: 'Horário próprio', dica: 'Só envia dentro da janela abaixo.' },
];

const ACOES: readonly OpcaoSeletor<AcaoAoTerminar>[] = ACOES_AO_TERMINAR.map((a) => ({
  valor: a,
  rotulo: ROTULO_ACAO_AO_TERMINAR[a],
}));

/**
 * Configurações → SDR com IA → Follow-up (R31.26): a sequência de tentativas quando o lead some,
 * o horário de envio, o que fazer ao terminar e o template do WhatsApp oficial fora da janela de
 * 24 h. Salvar e descartar como nas outras abas; os erros da API aparecem nos campos.
 */
@Component({
  selector: 'app-follow-up-sdr',
  imports: [
    Alternador,
    AreaTexto,
    Botao,
    CampoTexto,
    Cartao,
    EditorHorario,
    Esqueleto,
    EstadoVazio,
    GrupoOpcoes,
    Seletor,
    TemplateFollowUpCanal,
  ],
  template: `
    <div class="parte">
      @if (erro(); as falha) {
        <app-estado-vazio
          variante="erro"
          titulo="Não conseguimos carregar o follow-up do SDR"
          [falha]="falha"
          [texto]="falha.resumo"
          [codigo]="falha.ehFalhaDoServidor ? falha.requisicaoId : null"
        >
          <button appBotao type="button" variante="invertido" (click)="carregar()">
            Tentar de novo
          </button>
        </app-estado-vazio>
      } @else if (rascunho() === null) {
        <app-cartao>
          <div class="esqueleto" aria-busy="true">
            <p class="visualmente-oculto" role="status">Carregando o follow-up…</p>
            <app-esqueleto largura="35%" />
            <app-esqueleto forma="bloco" altura="96px" />
          </div>
        </app-cartao>
      } @else {
        @let r = rascunho()!;
        <form class="formulario" (submit)="$event.preventDefault(); salvar()">
          <app-cartao>
            <div class="bloco">
              <h3 class="titulo">Follow-up quando o lead não responde</h3>
              <p class="texto">
                Se o lead some, a IA retoma a conversa nas esperas que você definir. Fica desligado
                até você ligar, porque manda mensagem a lead de verdade.
              </p>
              <app-alternador
                rotulo="Fazer follow-up"
                [valor]="r.ativo"
                (valorChange)="mudar({ ativo: $event })"
              />
              <p class="aviso" role="note">
                Só vale nos canais em modo automático. No modo sugestão, quem cuida da conversa
                decide.
              </p>
            </div>
          </app-cartao>

          <app-cartao>
            <div class="bloco">
              <h3 class="titulo" id="fu-tentativas">Tentativas</h3>
              <p class="texto">
                De {{ limites.tentativas.min }} a {{ limites.tentativas.max }} tentativas, em ordem.
                A primeira conta da última mensagem da IA sem resposta; cada uma das outras conta da
                anterior.
              </p>
              <ol class="tentativas" aria-labelledby="fu-tentativas">
                @for (t of r.tentativas; track t.id; let i = $index; let ultima = $last) {
                  <li class="tentativa" [attr.data-tentativa]="i">
                    <div class="tentativa__topo">
                      <h4 class="tentativa__titulo">Tentativa {{ i + 1 }}</h4>
                      <div class="item__acoes">
                        <button
                          appBotao
                          type="button"
                          tamanho="sm"
                          [icone]="iconeSubir"
                          [attr.aria-label]="'Subir a tentativa ' + (i + 1)"
                          [disabled]="i === 0"
                          (click)="mover(i, -1)"
                        ></button>
                        <button
                          appBotao
                          type="button"
                          tamanho="sm"
                          [icone]="iconeDescer"
                          [attr.aria-label]="'Descer a tentativa ' + (i + 1)"
                          [disabled]="ultima"
                          (click)="mover(i, 1)"
                        ></button>
                        <button
                          appBotao
                          type="button"
                          tamanho="sm"
                          [icone]="iconeRemover"
                          [attr.aria-label]="'Remover a tentativa ' + (i + 1)"
                          [disabled]="r.tentativas.length <= limites.tentativas.min"
                          (click)="remover(i)"
                        ></button>
                      </div>
                    </div>
                    <div class="espera">
                      <app-campo-texto
                        [rotulo]="'Espera da tentativa ' + (i + 1)"
                        tipo="number"
                        [minimo]="1"
                        [dica]="quando(i)"
                        [erro]="
                          erroEspera(t) ??
                          erroDoCampo('followUp.tentativas.' + i + '.esperaMinutos')
                        "
                        [valor]="t.espera"
                        (valorChange)="mudarTentativa(i, { espera: $event ?? '' })"
                      />
                      <app-seletor
                        [rotulo]="'Unidade da espera da tentativa ' + (i + 1)"
                        [opcoes]="unidades"
                        [valor]="t.unidade"
                        (valorChange)="mudarTentativa(i, { unidade: $event ?? 'minutos' })"
                      />
                    </div>
                    <app-grupo-opcoes
                      [rotulo]="'Como a tentativa ' + (i + 1) + ' é escrita'"
                      disposicao="pilulas"
                      [opcoes]="modos"
                      [valor]="t.modo"
                      (valorChange)="mudarTentativa(i, { modo: $event ?? 'IA' })"
                    />
                    @if (t.modo === 'IA') {
                      <app-area-texto
                        [rotulo]="'Instrução da IA na tentativa ' + (i + 1)"
                        [linhas]="3"
                        [maximoCaracteres]="limites.instrucao.max"
                        dica="O que a IA deve fazer ao retomar. Ela usa o histórico, a persona e a base de conhecimento."
                        [erro]="
                          erroTexto(t) ?? erroDoCampo('followUp.tentativas.' + i + '.instrucao')
                        "
                        [valor]="t.instrucao"
                        (valorChange)="mudarTentativa(i, { instrucao: $event })"
                      />
                    } @else {
                      <app-area-texto
                        [rotulo]="'Texto fixo da tentativa ' + (i + 1)"
                        [linhas]="3"
                        [maximoCaracteres]="limites.texto.max"
                        dica="Não gasta tokens. A assistente assina com o nome definido na persona."
                        [erro]="erroTexto(t) ?? erroDoCampo('followUp.tentativas.' + i + '.texto')"
                        [valor]="t.texto"
                        (valorChange)="mudarTentativa(i, { texto: $event })"
                      />
                      @if (variaveis().length > 0) {
                        <div class="variaveis">
                          <span class="variaveis__rotulo" [id]="'fu-var-' + i"
                            >Inserir no texto:</span
                          >
                          <ul class="variaveis__lista" [attr.aria-labelledby]="'fu-var-' + i">
                            @for (v of variaveis(); track v.nome) {
                              <li>
                                <button
                                  type="button"
                                  class="variavel"
                                  [title]="v.descricao + ' · ex.: ' + v.exemplo"
                                  [attr.aria-label]="
                                    'Inserir ' + v.descricao + ' na tentativa ' + (i + 1)
                                  "
                                  (mousedown)="$event.preventDefault()"
                                  (click)="inserirVariavel(i, v)"
                                >
                                  {{ v.descricao }}
                                </button>
                              </li>
                            }
                          </ul>
                        </div>
                      }
                      @if (previa(t); as p) {
                        <p class="previa"><span class="previa__rotulo">Prévia: </span>{{ p }}</p>
                      }
                    }
                  </li>
                }
              </ol>
              <div>
                <button
                  appBotao
                  type="button"
                  [icone]="iconeAcrescentar"
                  [disabled]="r.tentativas.length >= limites.tentativas.max"
                  (click)="acrescentar()"
                >
                  Acrescentar tentativa
                </button>
              </div>
              @if (erroDoCampo('followUp.tentativas'); as e) {
                <p class="erro" role="alert">{{ e }}</p>
              }
            </div>
          </app-cartao>

          <app-cartao>
            <div class="bloco">
              <h3 class="titulo">Horário de envio</h3>
              <p class="texto">Fora do horário, a tentativa espera a próxima abertura.</p>
              <app-grupo-opcoes
                rotulo="Quando enviar"
                [opcoes]="horarios"
                [valor]="r.horarioTipo"
                (valorChange)="mudar({ horarioTipo: $event ?? 'QUALQUER' })"
              />
              @if (r.horarioTipo === 'PROPRIO') {
                <app-editor-horario
                  [horario]="r.janela"
                  (horarioChange)="mudar({ janela: $event })"
                />
                @if (erroHorario(); as e) {
                  <p class="erro" role="alert">{{ e }}</p>
                }
              }
              @if (erroDoCampo('followUp.horario'); as e) {
                <p class="erro" role="alert">{{ e }}</p>
              }
            </div>
          </app-cartao>

          <app-cartao>
            <div class="bloco">
              <h3 class="titulo">Ao terminar</h3>
              <p class="texto">
                O que fazer quando a última tentativa também fica sem resposta. Esta etapa não manda
                mensagem, então não espera o horário de envio.
              </p>
              <div class="espera">
                <app-campo-texto
                  rotulo="Esperar antes de agir"
                  tipo="number"
                  [minimo]="1"
                  dica="Depois da última tentativa sem resposta."
                  [erro]="erroTermino() ?? erroDoCampo('followUp.aoTerminar.esperaMinutos')"
                  [valor]="r.aoTerminarEspera"
                  (valorChange)="mudar({ aoTerminarEspera: $event ?? '' })"
                />
                <app-seletor
                  rotulo="Unidade da espera ao terminar"
                  [opcoes]="unidades"
                  [valor]="r.aoTerminarUnidade"
                  (valorChange)="mudar({ aoTerminarUnidade: $event ?? 'minutos' })"
                />
              </div>
              <app-seletor
                rotulo="Ação ao terminar"
                [opcoes]="acoes"
                [valor]="r.aoTerminarAcao"
                [dica]="explicacao[r.aoTerminarAcao]"
                (valorChange)="mudar({ aoTerminarAcao: $event ?? 'ENCERRAR' })"
              />
            </div>
          </app-cartao>

          <app-cartao>
            <div class="bloco">
              <h3 class="titulo">WhatsApp oficial fora da janela de 24 h</h3>
              <p class="texto">
                Depois de 24 h sem mensagem do lead, o WhatsApp oficial só aceita um template
                aprovado. Escolha qual enviar em cada canal; ele conta como a última tentativa.
              </p>
              <p class="aviso" role="note">
                No Instagram e no Messenger, depois de 24 h sem mensagem do lead não é possível
                enviar: a sequência termina ali.
              </p>
              @for (canal of canaisOficiais(); track canal.canalId) {
                <app-template-follow-up-canal
                  [canal]="canal"
                  [variaveisConhecidas]="nomesDeVariaveis()"
                />
              } @empty {
                <p class="texto">
                  Nenhum canal do WhatsApp oficial com o SDR ligado. Ligue o modo do canal na aba
                  Canais para escolher o template.
                </p>
              }
            </div>
          </app-cartao>

          @if (erroSalvar(); as falha) {
            <p class="erro" role="alert">Não foi possível salvar. {{ falha.resumo }}</p>
          }
          @if (problemas().length > 0 && tentouSalvar()) {
            <ul class="erro" role="alert" aria-label="O que corrigir antes de salvar">
              @for (p of problemas(); track p) {
                <li>{{ p }}</li>
              }
            </ul>
          }
          <div class="rodape">
            <button
              appBotao
              type="button"
              [icone]="iconeDescartar"
              [disabled]="!mudou() || salvando()"
              (click)="descartar()"
            >
              Descartar alterações
            </button>
            <button
              appBotao
              type="submit"
              variante="invertido"
              [icone]="iconeSalvar"
              [carregando]="salvando()"
              [disabled]="!mudou() || salvando()"
            >
              Salvar
            </button>
          </div>
        </form>
      }
    </div>
  `,
  styleUrl: './sdr-comum.scss',
  styles: `
    .tentativas {
      display: grid;
      gap: var(--esp-4);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .tentativa {
      display: grid;
      gap: var(--esp-3);
      min-width: 0;
      padding: var(--esp-4);
      border: 1px solid var(--cor-borda);
      border-radius: var(--raio-md);
      background: var(--cor-superficie);
    }

    .tentativa__topo {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--esp-2);
    }

    .tentativa__titulo {
      margin: 0;
      font: var(--fonte-rotulo);
    }

    .espera {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 1fr);
      gap: var(--esp-3);
      align-items: start;
    }

    .variaveis {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--esp-2);
    }

    .variaveis__rotulo {
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .variaveis__lista {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-2);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .variavel {
      min-height: 32px;
      padding: 0 var(--esp-3);
      border: 1px solid var(--cor-borda);
      border-radius: var(--raio-pilula);
      background: var(--cor-superficie-2);
      color: var(--cor-texto);
      font: var(--fonte-corpo-sm);
      cursor: pointer;

      &:hover {
        background: var(--cor-superficie-3);
      }

      &:focus-visible {
        outline: 2px solid var(--cor-foco);
        outline-offset: 2px;
      }
    }

    .previa {
      margin: 0;
      padding: var(--esp-3);
      border-radius: var(--raio-md);
      background: var(--cor-superficie-2);
      font: var(--fonte-corpo-sm);
      overflow-wrap: anywhere;
      white-space: pre-wrap;
    }

    .previa__rotulo {
      font-weight: 600;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FollowUpSdr {
  private readonly api = inject(SdrConfigApi);
  private readonly apiAtendimento = inject(AtendimentoConfigApi);
  private readonly avisos = inject(AvisosService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);

  protected readonly limites = LIMITES_FOLLOW_UP;
  protected readonly unidades = UNIDADES;
  protected readonly modos = MODOS;
  protected readonly horarios = HORARIOS;
  protected readonly acoes = ACOES;
  protected readonly explicacao = EXPLICACAO_AO_TERMINAR;
  protected readonly iconeSalvar = LucideSave;
  protected readonly iconeDescartar = LucideUndo2;
  protected readonly iconeAcrescentar = LucidePlus;
  protected readonly iconeRemover = LucideTrash2;
  protected readonly iconeSubir = LucideArrowUp;
  protected readonly iconeDescer = LucideArrowDown;
  protected readonly iconeTentar = LucideRefreshCw;

  protected readonly config = signal<ConfiguracaoSdr | null>(null);
  protected readonly rascunho = signal<RascunhoFollowUp | null>(null);
  protected readonly canais = signal<readonly CanalSdr[]>([]);
  protected readonly variaveis = signal<readonly Variavel[]>([]);
  /** `null` = a lista de variáveis não carregou: não conferir. */
  protected readonly nomesDeVariaveis = computed<readonly string[] | null>(() =>
    this.variaveis().length > 0 ? this.variaveis().map((v) => v.nome) : null,
  );
  protected readonly erro = signal<ErroApi | null>(null);
  protected readonly erroSalvar = signal<ErroApi | null>(null);
  protected readonly salvando = signal(false);
  protected readonly tentouSalvar = signal(false);

  protected readonly canaisOficiais = computed(() =>
    this.canais().filter((c) => ehCanalOficial(c.tipo) && c.modo !== 'DESLIGADO'),
  );
  protected readonly mudou = computed(() => {
    const r = this.rascunho();
    const c = this.config();
    return r !== null && c !== null && mudouFollowUp(r, c.followUp);
  });
  protected readonly problemas = computed(() => {
    const r = this.rascunho();
    return r === null ? [] : errosDoRascunho(r, this.nomesDeVariaveis());
  });

  constructor() {
    void this.carregar();
  }

  protected async carregar(): Promise<void> {
    this.erro.set(null);
    try {
      const [geral, canais] = await Promise.all([this.api.geral(), this.api.canais()]);
      this.canais.set(canais);
      this.aplicar(geral.configuracao);
      // As variáveis só ajudam: sem elas a tela segue e a API confere ao salvar.
      this.apiAtendimento
        .variaveis()
        .then((v) => this.variaveis.set(v))
        .catch(() => this.variaveis.set([]));
    } catch (falha) {
      this.erro.set(erroDaApi(falha));
    }
  }

  private aplicar(c: ConfiguracaoSdr): void {
    this.config.set(c);
    this.rascunho.set(rascunhoDoFollowUp(c.followUp));
    this.erroSalvar.set(null);
    this.tentouSalvar.set(false);
  }

  protected mudar(parte: Partial<RascunhoFollowUp>): void {
    this.rascunho.update((r) => (r ? { ...r, ...parte } : r));
  }

  protected mudarTentativa(indice: number, parte: Partial<TentativaEditavel>): void {
    this.rascunho.update((r) =>
      r
        ? {
            ...r,
            tentativas: r.tentativas.map((t, i) => (i === indice ? { ...t, ...parte } : t)),
          }
        : r,
    );
  }

  protected acrescentar(): void {
    this.rascunho.update((r) =>
      r && r.tentativas.length < LIMITES_FOLLOW_UP.tentativas.max
        ? {
            ...r,
            tentativas: [
              ...r.tentativas,
              tentativaEditavel({ esperaMinutos: 1440, modo: 'IA', instrucao: '' }),
            ],
          }
        : r,
    );
  }

  protected remover(indice: number): void {
    this.rascunho.update((r) =>
      r && r.tentativas.length > LIMITES_FOLLOW_UP.tentativas.min
        ? { ...r, tentativas: r.tentativas.filter((_, i) => i !== indice) }
        : r,
    );
  }

  protected mover(indice: number, passo: -1 | 1): void {
    this.rascunho.update((r) => {
      const destino = indice + passo;
      if (!r || destino < 0 || destino >= r.tentativas.length) {
        return r;
      }
      const lista = [...r.tentativas];
      [lista[indice], lista[destino]] = [lista[destino], lista[indice]];
      return { ...r, tentativas: lista };
    });
  }

  protected quando(indice: number): string {
    return quandoDaTentativa(indice);
  }

  protected erroEspera(t: TentativaEditavel): string | null {
    return erroDaEspera(t.espera, t.unidade);
  }

  protected erroTexto(t: TentativaEditavel): string | null {
    return erroDoTextoDaTentativa(t, this.nomesDeVariaveis());
  }

  protected erroTermino(): string | null {
    const r = this.rascunho();
    return r ? erroDaEspera(r.aoTerminarEspera, r.aoTerminarUnidade) : null;
  }

  protected erroHorario(): string | null {
    const r = this.rascunho();
    return r?.horarioTipo === 'PROPRIO' ? erroDoHorarioProprio(r.janela) : null;
  }

  protected previa(t: TentativaEditavel): string | null {
    const texto = t.texto.trim();
    return texto ? aplicarExemplos(texto, this.variaveis()) : null;
  }

  /** Põe `{{variavel}}` no cursor do texto da tentativa (ou no fim) e devolve o foco ao campo. */
  protected inserirVariavel(indice: number, variavel: Variavel): void {
    const campo = this.host.nativeElement.querySelector<HTMLTextAreaElement>(
      `[data-tentativa="${indice}"] textarea`,
    );
    const atual = this.rascunho()?.tentativas[indice]?.texto ?? '';
    const trecho = `{{${variavel.nome}}}`;
    const inicio = campo?.selectionStart ?? atual.length;
    const fim = campo?.selectionEnd ?? atual.length;
    const novo = atual.slice(0, inicio) + trecho + atual.slice(fim);
    this.mudarTentativa(indice, { texto: novo });
    if (campo) {
      campo.value = novo;
      campo.focus();
      const cursor = inicio + trecho.length;
      campo.setSelectionRange(cursor, cursor);
    }
  }

  protected descartar(): void {
    const c = this.config();
    if (c) {
      this.aplicar(c);
    }
  }

  protected async salvar(): Promise<void> {
    const r = this.rascunho();
    if (!r || this.salvando()) {
      return;
    }
    this.tentouSalvar.set(true);
    if (this.problemas().length > 0) {
      return;
    }
    this.salvando.set(true);
    this.erroSalvar.set(null);
    try {
      this.aplicar(await this.api.salvarGeral({ followUp: montarFollowUp(r) }));
      this.avisos.sucesso('Follow-up do SDR salvo.');
    } catch (falha) {
      this.erroSalvar.set(erroDaApi(falha));
    } finally {
      this.salvando.set(false);
    }
  }

  protected erroDoCampo(caminho: string): string | null {
    return this.erroSalvar()?.mensagemDoCampo(caminho) ?? null;
  }
}
