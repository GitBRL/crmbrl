import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  inject,
  model,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { erroDaApi } from '../../nucleo/api/erro-api';
import { Botao } from '../../ui/botao/botao';
import { CampoTexto } from '../../ui/campo-texto/campo-texto';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { ContatosApi } from '../../paginas/contatos/contatos.api';
import type { Contato } from '../../paginas/contatos/contatos.tipos';
import { formatarTelefone, normalizarTelefone } from '../../paginas/contatos/contatos.tipos';

/** Espera depois da última tecla antes de buscar o contato. */
export const ATRASO_BUSCA_CONTATO_MS = 300;
const MAXIMO_RESULTADOS = 8;

export interface ContatoEscolhido {
  readonly id: string;
  readonly nome: string;
  readonly telefone: string | null;
  readonly email: string | null;
}

/**
 * Passo "escolher contato" compartilhado (G10 Novo atendimento e G13 Nova ligação): busca por nome,
 * telefone ou e-mail (com pausa) ou cria um contato novo (nome e telefone). `escolhido` guarda a
 * escolha (vira `null` ao digitar de novo); `contatoEscolhido` dispara ao clicar num resultado e
 * `contatoCriado` depois de criar um contato. O conteúdo projetado aparece entre a lista e o botão
 * de alternar (avisos de quem usa). O botão de confirmar fica com quem usa: `criando()` diz se o
 * formulário de novo contato está aberto e `criarContato()` o envia.
 */
@Component({
  selector: 'app-escolher-contato',
  imports: [Botao, CampoTexto, Esqueleto],
  template: `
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
        <ng-content />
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
  `,
  styles: `
    :host {
      display: block;
    }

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

    .novo__alternar {
      justify-self: start;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EscolherContato {
  readonly escolhido = model<ContatoEscolhido | null>(null);
  /** Clique num resultado da busca. */
  readonly contatoEscolhido = output<ContatoEscolhido>();
  /** Contato novo criado (já está em `escolhido`). */
  readonly contatoCriado = output<ContatoEscolhido>();

  private readonly contatosApi = inject(ContatosApi);

  protected readonly termo = signal('');
  protected readonly resultados = signal<readonly Contato[] | null>(null);
  protected readonly buscando = signal(false);
  protected readonly erroBusca = signal<string | null>(null);
  readonly criando = signal(false);
  protected readonly nome = signal('');
  protected readonly telefone = signal('');
  protected readonly tentouCriar = signal(false);
  readonly criandoContato = signal(false);
  protected readonly erroCriar = signal<string | null>(null);

  protected readonly erroTelefone = computed(() => {
    const digitos = this.telefone().replace(/\D/g, '');
    if (!digitos) {
      return 'Digite o telefone.';
    }
    return digitos.length >= 10 && digitos.length <= 15
      ? null
      : 'Digite o telefone com DDD, como (11) 98765-4321.';
  });

  private espera: ReturnType<typeof setTimeout> | undefined;
  private geracao = 0;
  private readonly primeiroCampo = viewChild(CampoTexto);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.espera));
    afterNextRender(() => this.focar());
  }

  /** Põe o foco no primeiro campo da etapa em tela (depois que ela entra na tela). */
  focar(): void {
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

  protected escolher(contato: ContatoEscolhido): void {
    const escolhido = {
      id: contato.id,
      nome: contato.nome,
      telefone: contato.telefone,
      email: contato.email,
    };
    this.escolhido.set(escolhido);
    this.contatoEscolhido.emit(escolhido);
  }

  async criarContato(): Promise<void> {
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
      const escolhido = {
        id: contato.id,
        nome: contato.nome,
        telefone: contato.telefone,
        email: contato.email,
      };
      this.escolhido.set(escolhido);
      this.criando.set(false);
      this.contatoCriado.emit(escolhido);
    } catch (falha) {
      this.erroCriar.set(erroDaApi(falha).mensagem);
    } finally {
      this.criandoContato.set(false);
    }
  }

  protected alternarCriar(criando: boolean): void {
    this.criando.set(criando);
    this.focar();
  }
}
