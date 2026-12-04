import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LucideArrowLeft, LucideSend } from '@lucide/angular';
import { firstValueFrom } from 'rxjs';

import { MAXIMO_MENSAGEM_WHATSAPP } from '../../layout/whatsapp/nova-conversa-whatsapp';
import { type ErroApi, erroDaApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { podeGerenciarCanais } from '../../nucleo/sessao/perfil';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { AreaTexto } from '../../ui/area-texto/area-texto';
import { Botao } from '../../ui/botao/botao';
import { CampoTexto } from '../../ui/campo-texto/campo-texto';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { EstadoVazio } from '../../ui/estado-vazio/estado-vazio';
import { Modal } from '../../ui/modal/modal';
import { Selo } from '../../ui/selo/selo';
import { Seletor } from '../../ui/seletor/seletor';
import { ContatosApi } from '../contatos/contatos.api';
import type { Contato } from '../contatos/contatos.tipos';
import { formatarTelefone, normalizarTelefone } from '../contatos/contatos.tipos';
import { AtendimentoApi } from './atendimento.api';
import type { CanalDoAtendimento, EnvioDeTemplate } from './atendimento.tipos';
import { SeletorTemplate } from './seletor-template';

/** Espera depois da última tecla antes de buscar o contato. */
export const ATRASO_BUSCA_CONTATO_MS = 300;
const MAXIMO_RESULTADOS = 8;

type Passo = 'contato' | 'mensagem';

interface ContatoEscolhido {
  readonly id: string;
  readonly nome: string;
  readonly telefone: string | null;
  readonly email: string | null;
}

/**
 * Janela "Novo atendimento" (G10), aberta pelo botão da lista de conversas. Passo 1: escolher um
 * contato (busca por nome, telefone ou e-mail) ou criar um novo (nome e telefone); se ele já tem
 * conversa em aberto, leva até ela em vez de duplicar. Passo 2: canal (WhatsApp, WhatsApp oficial
 * com template, ou e-mail) e primeira mensagem; ao enviar, abre a conversa nova. Os erros da API
 * aparecem na janela, sem perder o que foi digitado.
 */
@Component({
  selector: 'app-novo-atendimento',
  imports: [
    AreaTexto,
    Botao,
    CampoTexto,
    Esqueleto,
    EstadoVazio,
    Modal,
    RouterLink,
    Selo,
    Seletor,
    SeletorTemplate,
  ],
  template: `
    <app-modal titulo="Novo atendimento" [aberto]="true" (fechado)="fechado.emit()" largura="md">
      @if (passo() === 'contato') {
        <div class="novo">
          @if (!criando()) {
            <app-campo-texto
              rotulo="Buscar contato"
              placeholder="Nome, telefone ou e-mail"
              autocomplete="off"
              [valor]="termo()"
              (valorChange)="digitar($event)"
            />
            @if (erroBusca(); as erro) {
              <p class="novo__erro" role="alert">{{ erro }}</p>
            }
            @if (buscando()) {
              <p class="visualmente-oculto" role="status">Buscando contatos…</p>
              <app-esqueleto [linhas]="2" />
            } @else if (resultados(); as lista) {
              @if (lista.length === 0) {
                <p class="novo__texto" role="status">Nenhum contato encontrado.</p>
              } @else {
                <ul class="novo__lista" aria-label="Contatos encontrados">
                  @for (contato of lista; track contato.id) {
                    <li>
                      <button
                        type="button"
                        class="novo__contato"
                        [attr.aria-pressed]="escolhido()?.id === contato.id"
                        (click)="escolher(contato)"
                      >
                        <span class="novo__nome">{{ contato.nome }}</span>
                        <span class="novo__meio">{{ meios(contato) }}</span>
                      </button>
                    </li>
                  }
                </ul>
              }
            }
            @if (escolhido(); as pessoa) {
              @if (verificando()) {
                <p class="visualmente-oculto" role="status">Conferindo conversas abertas…</p>
              } @else if (conversaAberta(); as conversaId) {
                <div class="novo__aviso" role="status">
                  <span>Este contato já tem uma conversa aberta.</span>
                  <a
                    appBotao
                    variante="contorno"
                    tamanho="sm"
                    [routerLink]="['/atendimento', conversaId]"
                    (click)="fechado.emit()"
                  >
                    Abrir conversa
                  </a>
                </div>
              } @else {
                <p class="novo__texto">
                  Escolhido: <strong>{{ pessoa.nome }}</strong>
                </p>
              }
            }
            <button
              appBotao
              type="button"
              variante="neutro"
              tamanho="sm"
              class="novo__alternar"
              (click)="alternarCriar(true)"
            >
              Novo contato
            </button>
          } @else {
            <form class="novo__form" novalidate (submit)="$event.preventDefault(); criarContato()">
              <app-campo-texto
                rotulo="Nome"
                autocomplete="off"
                [obrigatorio]="true"
                [erro]="tentouCriar() && !nome().trim() ? 'Digite o nome.' : null"
                [(valor)]="nome"
              />
              <app-campo-texto
                rotulo="Telefone (com DDD)"
                tipo="tel"
                autocomplete="off"
                placeholder="(11) 98765-4321"
                [obrigatorio]="true"
                [erro]="tentouCriar() ? erroTelefone() : null"
                [(valor)]="telefone"
              />
              @if (erroCriar(); as erro) {
                <p class="novo__erro" role="alert">{{ erro }}</p>
              }
            </form>
            <button
              appBotao
              type="button"
              variante="neutro"
              tamanho="sm"
              class="novo__alternar"
              (click)="alternarCriar(false)"
            >
              Buscar contato existente
            </button>
          }
        </div>
      } @else {
        <div class="novo">
          <p class="novo__texto">
            Para <strong>{{ escolhido()?.nome }}</strong>
          </p>
          @if (erroCanais(); as erro) {
            <app-estado-vazio
              compacto
              variante="erro"
              [falha]="erro"
              titulo="Não conseguimos carregar os canais"
              [texto]="erro.resumo"
            >
              <button
                appBotao
                type="button"
                tamanho="sm"
                variante="contorno"
                (click)="carregarCanais()"
              >
                Tentar de novo
              </button>
            </app-estado-vazio>
          } @else if (canais() === null) {
            <p class="visualmente-oculto" role="status">Carregando os canais…</p>
            <app-esqueleto [linhas]="3" />
          } @else if (canais()!.length === 0) {
            <app-estado-vazio
              compacto
              titulo="Nenhum canal disponível para este contato"
              texto="Não há WhatsApp conectado (e o contato precisa de telefone) nem e-mail ativo (e o contato precisa de e-mail)."
            >
              @if (podeConfigurar()) {
                <a appBotao variante="contorno" tamanho="sm" routerLink="/configuracoes/canais">
                  Abrir Configurações > Canais
                </a>
              }
            </app-estado-vazio>
          } @else {
            @if (canais()!.length > 1) {
              <app-seletor rotulo="Canal" [opcoes]="opcoes()" [(valor)]="canalId" />
            } @else {
              <p class="novo__texto">
                Por <strong>{{ canais()![0].nome }}</strong>
              </p>
            }
            @if (oficial()) {
              <app-selo variante="menta" tamanho="sm">Oficial</app-selo>
              <p class="novo__texto">
                No WhatsApp oficial a primeira mensagem é um template aprovado pela Meta. Escolha um
                e preencha as variáveis.
              </p>
              <app-seletor-template
                [canalId]="canalId()"
                [envio]="enviarTemplate"
                (concluido)="aoConcluir()"
              />
            } @else if (canalId()) {
              <form class="novo__form" novalidate (submit)="$event.preventDefault(); enviarTexto()">
                @if (email()) {
                  <app-campo-texto
                    rotulo="Assunto"
                    autocomplete="off"
                    [obrigatorio]="true"
                    [erro]="tentouEnviar() && !assunto().trim() ? 'Escreva o assunto.' : null"
                    [(valor)]="assunto"
                  />
                }
                <app-area-texto
                  rotulo="Mensagem"
                  [linhas]="4"
                  [maximoCaracteres]="maximo"
                  [obrigatorio]="true"
                  [erro]="tentouEnviar() && !texto().trim() ? 'Escreva a mensagem.' : null"
                  [(valor)]="texto"
                />
              </form>
            }
            @if (erroEnvio(); as erro) {
              <p class="novo__erro" role="alert">{{ erro }}</p>
            }
          }
        </div>
      }
      <div modal-rodape>
        @if (passo() === 'mensagem') {
          <button
            appBotao
            type="button"
            variante="neutro"
            [icone]="icones.voltar"
            (click)="voltar()"
          >
            Voltar
          </button>
        }
        <button appBotao type="button" variante="contorno" (click)="fechado.emit()">
          Cancelar
        </button>
        @if (passo() === 'contato') {
          @if (criando()) {
            <button
              appBotao
              type="button"
              variante="invertido"
              [carregando]="criandoContato()"
              (click)="criarContato()"
            >
              Criar e continuar
            </button>
          } @else {
            <button
              appBotao
              type="button"
              variante="invertido"
              [disabled]="!podeContinuar()"
              (click)="continuar()"
            >
              Continuar
            </button>
          }
        } @else if (canalId() && !oficial()) {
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
    .novo,
    .novo__form {
      display: grid;
      gap: var(--esp-3);
    }

    .novo__texto,
    .novo__erro {
      margin: 0;
      font: var(--fonte-corpo-sm);
      color: var(--cor-texto-suave);
    }

    .novo__erro {
      color: var(--cor-erro);
    }

    .novo__lista {
      display: grid;
      gap: var(--esp-1);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    .novo__contato {
      display: grid;
      width: 100%;
      min-width: 0;
      padding: var(--esp-2) var(--esp-3);
      border: 1px solid var(--cor-borda);
      border-radius: var(--raio-md);
      background: transparent;
      color: var(--cor-texto);
      font: inherit;
      text-align: left;
      cursor: pointer;
    }

    .novo__contato:hover {
      background: var(--cor-superficie-realce, var(--cor-borda));
    }

    .novo__contato[aria-pressed='true'] {
      border-color: var(--cor-texto);
    }

    .novo__nome {
      overflow: hidden;
      font-weight: 600;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .novo__meio {
      overflow: hidden;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .novo__aviso {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-2);
      align-items: center;
      justify-content: space-between;
      padding: var(--esp-3);
      border: 1px solid var(--cor-borda);
      border-radius: var(--raio-md);
      font: var(--fonte-corpo-sm);
    }

    .novo__alternar {
      justify-self: start;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NovoAtendimento {
  /** A janela fechou (cancelar, Esc, depois de enviar ou ao abrir a conversa existente). */
  readonly fechado = output<void>();

  private readonly api = inject(AtendimentoApi);
  private readonly contatosApi = inject(ContatosApi);
  private readonly avisos = inject(AvisosService);
  private readonly router = inject(Router);
  private readonly sessao = inject(SessaoService);

  protected readonly icones = { enviar: LucideSend, voltar: LucideArrowLeft };
  protected readonly maximo = MAXIMO_MENSAGEM_WHATSAPP;
  protected readonly passo = signal<Passo>('contato');

  // Passo 1
  protected readonly termo = signal('');
  protected readonly resultados = signal<readonly Contato[] | null>(null);
  protected readonly buscando = signal(false);
  protected readonly erroBusca = signal<string | null>(null);
  protected readonly escolhido = signal<ContatoEscolhido | null>(null);
  protected readonly verificando = signal(false);
  protected readonly conversaAberta = signal<string | null>(null);
  protected readonly criando = signal(false);
  protected readonly nome = signal('');
  protected readonly telefone = signal('');
  protected readonly tentouCriar = signal(false);
  protected readonly criandoContato = signal(false);
  protected readonly erroCriar = signal<string | null>(null);

  // Passo 2
  protected readonly canais = signal<readonly CanalDoAtendimento[] | null>(null);
  protected readonly erroCanais = signal<ErroApi | null>(null);
  protected readonly canalId = signal<string | null>(null);
  protected readonly texto = signal('');
  protected readonly assunto = signal('');
  protected readonly tentouEnviar = signal(false);
  protected readonly enviando = signal(false);
  protected readonly erroEnvio = signal<string | null>(null);

  protected readonly podeConfigurar = computed(() => this.sessao.permite(podeGerenciarCanais));
  protected readonly podeContinuar = computed(
    () => !!this.escolhido() && !this.verificando() && !this.conversaAberta(),
  );
  protected readonly erroTelefone = computed(() => {
    const digitos = this.telefone().replace(/\D/g, '');
    if (!digitos) {
      return 'Digite o telefone.';
    }
    return digitos.length >= 10 && digitos.length <= 15
      ? null
      : 'Digite o telefone com DDD, como (11) 98765-4321.';
  });
  protected readonly opcoes = computed(() =>
    (this.canais() ?? []).map((canal) => ({
      valor: canal.id,
      rotulo: canal.tipo === 'WHATSAPP_OFICIAL' ? `${canal.nome} · Oficial` : canal.nome,
    })),
  );
  private readonly canalAtual = computed(() => this.canais()?.find((c) => c.id === this.canalId()));
  protected readonly oficial = computed(() => this.canalAtual()?.tipo === 'WHATSAPP_OFICIAL');
  protected readonly email = computed(() => this.canalAtual()?.tipo === 'EMAIL');

  private espera: ReturnType<typeof setTimeout> | undefined;
  private geracao = 0;

  /** O primeiro campo da etapa em tela: recebe o foco ao abrir e a cada troca de etapa. */
  private readonly primeiroCampo = viewChild(CampoTexto);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.espera));
    afterNextRender(() => this.focarPrimeiroCampo());
  }

  private focarPrimeiroCampo(): void {
    // Depois que a etapa nova entra na tela.
    setTimeout(() => this.primeiroCampo()?.focar());
  }

  protected meios(contato: Contato): string {
    return (
      [contato.telefone ? formatarTelefone(contato.telefone) : null, contato.email]
        .filter(Boolean)
        .join(' · ') || 'Sem telefone nem e-mail'
    );
  }

  protected digitar(valor: string | number | null): void {
    const termo = String(valor ?? '');
    this.termo.set(termo);
    this.escolhido.set(null);
    this.conversaAberta.set(null);
    clearTimeout(this.espera);
    if (termo.trim().length < 2) {
      this.geracao++;
      this.resultados.set(null);
      this.buscando.set(false);
      return;
    }
    this.espera = setTimeout(() => void this.buscar(termo.trim()), ATRASO_BUSCA_CONTATO_MS);
  }

  private async buscar(termo: string): Promise<void> {
    const minha = ++this.geracao;
    this.buscando.set(true);
    this.erroBusca.set(null);
    try {
      const pagina = await firstValueFrom(
        this.contatosApi.listarContatos({ busca: termo, porPagina: MAXIMO_RESULTADOS }),
      );
      if (minha === this.geracao) {
        this.resultados.set(pagina.itens);
      }
    } catch (falha) {
      if (minha === this.geracao) {
        this.erroBusca.set(erroDaApi(falha).mensagem);
      }
    } finally {
      if (minha === this.geracao) {
        this.buscando.set(false);
      }
    }
  }

  protected async escolher(contato: ContatoEscolhido): Promise<void> {
    this.escolhido.set({
      id: contato.id,
      nome: contato.nome,
      telefone: contato.telefone,
      email: contato.email,
    });
    this.conversaAberta.set(null);
    this.verificando.set(true);
    try {
      const pagina = await firstValueFrom(
        this.api.conversas({
          escopo: 'TODAS',
          contatoId: contato.id,
          status: ['ABERTA', 'PENDENTE'],
          porPagina: 1,
        }),
      );
      if (this.escolhido()?.id === contato.id) {
        this.conversaAberta.set(pagina.itens[0]?.id ?? null);
      }
    } catch {
      // Sem a conferência segue: a API continua a conversa em aberto no canal, se houver.
    } finally {
      this.verificando.set(false);
    }
  }

  protected async criarContato(): Promise<void> {
    this.tentouCriar.set(true);
    if (!this.nome().trim() || this.erroTelefone() || this.criandoContato()) {
      return;
    }
    this.criandoContato.set(true);
    this.erroCriar.set(null);
    try {
      const { contato } = await this.contatosApi.criarContato({
        nome: this.nome().trim(),
        telefone: normalizarTelefone(this.telefone()),
        origem: 'MANUAL',
      });
      await this.escolher(contato);
      this.criando.set(false);
      if (!this.conversaAberta()) {
        this.continuar();
      }
    } catch (falha) {
      this.erroCriar.set(erroDaApi(falha).mensagem);
    } finally {
      this.criandoContato.set(false);
    }
  }

  protected continuar(): void {
    if (!this.podeContinuar()) {
      return;
    }
    this.passo.set('mensagem');
    void this.carregarCanais();
    // No passo 2 o primeiro campo (assunto ou mensagem) só existe depois de escolher o canal.
  }

  protected alternarCriar(criando: boolean): void {
    this.criando.set(criando);
    this.focarPrimeiroCampo();
  }

  protected voltar(): void {
    this.passo.set('contato');
    this.erroEnvio.set(null);
    this.focarPrimeiroCampo();
  }

  protected async carregarCanais(): Promise<void> {
    const pessoa = this.escolhido();
    this.erroCanais.set(null);
    this.canais.set(null);
    try {
      const todos = await firstValueFrom(this.api.canais());
      const uteis = todos.filter((canal) => {
        if (!canal.ativo || !canal.disponivel || canal.conectado === false) {
          return false;
        }
        if (canal.tipo === 'WHATSAPP' || canal.tipo === 'WHATSAPP_OFICIAL') {
          return !!pessoa?.telefone;
        }
        return canal.tipo === 'EMAIL' && !!pessoa?.email;
      });
      this.canais.set(uteis);
      this.canalId.set(uteis.length === 1 ? uteis[0].id : null);
    } catch (falha) {
      this.erroCanais.set(erroDaApi(falha));
    }
  }

  protected async enviarTexto(): Promise<void> {
    const canalId = this.canalId();
    const texto = this.texto().trim();
    const assunto = this.assunto().trim();
    this.tentouEnviar.set(true);
    if (!canalId || !texto || (this.email() && !assunto) || this.enviando()) {
      return;
    }
    this.enviando.set(true);
    this.erroEnvio.set(null);
    try {
      await this.iniciar({ canalId, texto, ...(this.email() ? { assunto } : {}) });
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

  private async iniciar(dados: {
    canalId: string;
    texto?: string;
    assunto?: string;
    template?: EnvioDeTemplate;
    arquivoId?: string;
  }): Promise<void> {
    const conversa = await this.api.iniciarConversa({ ...dados, contatoId: this.escolhido()!.id });
    this.fechado.emit();
    this.avisos.sucesso('Conversa aberta no Atendimento.', { chave: 'novo-atendimento' });
    await this.router.navigate(['/atendimento', conversa.id]);
  }
}
