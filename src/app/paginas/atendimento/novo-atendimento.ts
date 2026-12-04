import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LucideArrowLeft, LucideSend } from '@lucide/angular';
import { firstValueFrom } from 'rxjs';

import { type ContatoEscolhido, EscolherContato } from '../../layout/contato/escolher-contato';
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
import { AtendimentoApi } from './atendimento.api';
import type { CanalDoAtendimento, EnvioDeTemplate } from './atendimento.tipos';
import { SeletorTemplate } from './seletor-template';

export { ATRASO_BUSCA_CONTATO_MS } from '../../layout/contato/escolher-contato';

type Passo = 'contato' | 'mensagem';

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
    EscolherContato,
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
        <app-escolher-contato
          [(escolhido)]="escolhido"
          (contatoEscolhido)="verificarConversa($event)"
          (contatoCriado)="aoCriar($event)"
        >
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
        </app-escolher-contato>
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
          @if (seletor()?.criando()) {
            <button
              appBotao
              type="button"
              variante="invertido"
              [carregando]="seletor()?.criandoContato()"
              (click)="seletor()?.criarContato()"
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
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NovoAtendimento {
  /** A janela fechou (cancelar, Esc, depois de enviar ou ao abrir a conversa existente). */
  readonly fechado = output<void>();

  private readonly api = inject(AtendimentoApi);
  private readonly avisos = inject(AvisosService);
  private readonly router = inject(Router);
  private readonly sessao = inject(SessaoService);

  protected readonly icones = { enviar: LucideSend, voltar: LucideArrowLeft };
  protected readonly maximo = MAXIMO_MENSAGEM_WHATSAPP;
  protected readonly passo = signal<Passo>('contato');

  // Passo 1
  protected readonly escolhido = signal<ContatoEscolhido | null>(null);
  protected readonly verificando = signal(false);
  private readonly conversaDe = signal<{ contatoId: string; conversaId: string | null } | null>(
    null,
  );
  protected readonly conversaAberta = computed(() => {
    const dado = this.conversaDe();
    return dado && dado.contatoId === this.escolhido()?.id ? dado.conversaId : null;
  });
  protected readonly seletor = viewChild(EscolherContato);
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
  protected readonly opcoes = computed(() =>
    (this.canais() ?? []).map((canal) => ({
      valor: canal.id,
      rotulo: canal.tipo === 'WHATSAPP_OFICIAL' ? `${canal.nome} · Oficial` : canal.nome,
    })),
  );
  private readonly canalAtual = computed(() => this.canais()?.find((c) => c.id === this.canalId()));
  protected readonly oficial = computed(() => this.canalAtual()?.tipo === 'WHATSAPP_OFICIAL');
  protected readonly email = computed(() => this.canalAtual()?.tipo === 'EMAIL');

  /** O primeiro campo da etapa em tela: recebe o foco ao abrir e a cada troca de etapa. */
  private readonly primeiroCampo = viewChild(CampoTexto);

  private focarPrimeiroCampo(): void {
    // Depois que a etapa nova entra na tela.
    setTimeout(() => (this.seletor() ?? this.primeiroCampo())?.focar());
  }

  /** Contato clicado na busca: confere se já tem conversa em aberto. */
  protected async verificarConversa(contato: ContatoEscolhido): Promise<void> {
    this.conversaDe.set(null);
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
      this.conversaDe.set({ contatoId: contato.id, conversaId: pagina.itens[0]?.id ?? null });
    } catch {
      // Sem a conferência segue: a API continua a conversa em aberto no canal, se houver.
    } finally {
      this.verificando.set(false);
    }
  }

  protected async aoCriar(contato: ContatoEscolhido): Promise<void> {
    await this.verificarConversa(contato);
    if (!this.conversaAberta()) {
      this.continuar();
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
