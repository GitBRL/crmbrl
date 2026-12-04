import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { LucideFileUp } from '@lucide/angular';
import { type ErroApi, erroDaApi } from '../../../nucleo/api/erro-api';
import { AvisosService } from '../../../nucleo/avisos.service';
import { SessaoService } from '../../../nucleo/sessao/sessao.service';
import { AreaTexto } from '../../../ui/area-texto/area-texto';
import { Botao } from '../../../ui/botao/botao';
import { Modal } from '../../../ui/modal/modal';
import { SdrConfigApi } from './sdr.api';
import type { ResumoItensPacote, ResumoPacoteSdr } from './sdr.tipos';

/** Tamanho máximo do arquivo (o mesmo corpo máximo da API). */
export const TAMANHO_MAXIMO_DO_PACOTE = 1_000_000;

/** Lê o texto do pacote; devolve o JSON ou a mensagem do que está errado. */
export function lerPacote(
  texto: string,
): { readonly pacote: unknown; readonly erro?: never } | { readonly erro: string } {
  const limpo = texto.trim();
  if (limpo === '') {
    return { erro: 'Escolha um arquivo .json ou cole o conteúdo do pacote.' };
  }
  if (limpo.length > TAMANHO_MAXIMO_DO_PACOTE) {
    return { erro: 'O pacote passa de 1 MB.' };
  }
  try {
    const pacote: unknown = JSON.parse(limpo);
    if (typeof pacote !== 'object' || pacote === null || Array.isArray(pacote)) {
      return { erro: 'O pacote deve ser um objeto JSON (começa com "{").' };
    }
    return { pacote };
  } catch {
    return { erro: 'O conteúdo não é um JSON válido. Confira vírgulas, aspas e chaves.' };
  }
}

/**
 * "Importar pacote" (R31.28), só Admin: escolhe o arquivo `.json` (ou cola o conteúdo), **Conferir**
 * mostra o que mudaria sem gravar e **Aplicar** grava tudo de uma vez. `aplicado` avisa a tela para recarregar.
 */
@Component({
  selector: 'app-importar-pacote-sdr',
  imports: [AreaTexto, Botao, Modal],
  template: `
    @if (sessao.ehAdmin()) {
      <button appBotao type="button" [icone]="iconeArquivo" (click)="abrir()">
        Importar pacote
      </button>
    }
    <app-modal titulo="Importar pacote do SDR" largura="lg" [(aberto)]="aberto">
      <div class="formulario">
        <p class="texto">
          O pacote traz a persona, os artigos e os critérios do SDR num arquivo JSON. Primeiro
          confira o que muda; nada é gravado até você aplicar.
        </p>
        <label class="arquivo">
          <span class="arquivo__rotulo">Arquivo do pacote (.json)</span>
          <input
            class="arquivo__campo"
            type="file"
            accept=".json,application/json"
            (change)="escolher($event)"
          />
        </label>
        <app-area-texto
          rotulo="Ou cole o conteúdo do pacote"
          [linhas]="6"
          [maximoLinhas]="12"
          [valor]="texto()"
          (valorChange)="mudouTexto($event)"
        />
        @if (erroLocal(); as problema) {
          <p class="erro" role="alert">{{ problema }}</p>
        }
        @if (erroApi(); as falha) {
          <div class="erro" role="alert">
            <p>{{ falha.resumo }}</p>
            @if (falha.campos.length > 1) {
              <ul class="lista-erros">
                @for (c of falha.campos; track c.campo) {
                  <li>
                    <code>{{ c.campo }}</code
                    >: {{ c.mensagens.join('; ') }}
                  </li>
                }
              </ul>
            }
          </div>
        }
        @if (resumo(); as r) {
          <section class="resumo" aria-label="O que o pacote muda" aria-live="polite">
            <h3 class="resumo__titulo">O que muda</h3>
            <div class="resumo__bloco">
              <h4 class="resumo__sub">Configuração</h4>
              @if (r.configuracao.alteracoes.length === 0) {
                <p class="texto">Nenhuma mudança na configuração.</p>
              } @else {
                <ul class="resumo__lista">
                  @for (a of r.configuracao.alteracoes; track a.campo) {
                    <li>
                      <strong>{{ a.campo }}</strong
                      >: <span class="antes">{{ a.antes }}</span> →
                      <span class="depois">{{ a.depois }}</span>
                    </li>
                  }
                </ul>
              }
            </div>
            @for (parte of partes(r); track parte.rotulo) {
              <div class="resumo__bloco">
                <h4 class="resumo__sub">{{ parte.rotulo }}</h4>
                <p class="texto">
                  {{ parte.itens.novos.length }} novo(s),
                  {{ parte.itens.atualizados.length }} atualizado(s),
                  {{ parte.itens.inativados.length }} inativado(s), {{ parte.itens.mantidos }} sem
                  mudança.
                </p>
                @for (grupo of grupos(parte.itens); track grupo.rotulo) {
                  <p class="grupo">
                    <strong>{{ grupo.rotulo }}:</strong> {{ grupo.nomes.join(', ') }}
                  </p>
                }
              </div>
            }
            @if (r.avisos.length > 0) {
              <div class="resumo__bloco">
                <h4 class="resumo__sub">Avisos</h4>
                <ul class="resumo__lista">
                  @for (aviso of r.avisos; track $index) {
                    <li>{{ aviso }}</li>
                  }
                </ul>
              </div>
            }
          </section>
        }
      </div>
      <div modal-rodape class="rodape-modal">
        <span class="espaco"></span>
        <button appBotao type="button" [disabled]="ocupado()" (click)="fechar()">Cancelar</button>
        <button
          appBotao
          type="button"
          [carregando]="conferindo()"
          [disabled]="ocupado()"
          (click)="conferir()"
        >
          Conferir
        </button>
        <button
          appBotao
          type="button"
          variante="invertido"
          [carregando]="aplicando()"
          [disabled]="!podeAplicar()"
          (click)="aplicar()"
        >
          Aplicar
        </button>
      </div>
    </app-modal>
  `,
  styles: `
    :host {
      display: contents;
    }

    .formulario,
    .resumo,
    .resumo__bloco {
      display: grid;
      gap: var(--esp-3);
      min-width: 0;
    }

    .texto {
      margin: 0;
      color: var(--cor-texto-suave);
    }

    .arquivo {
      display: grid;
      gap: var(--esp-2);
    }

    .arquivo__rotulo {
      font: var(--fonte-rotulo);
    }

    .arquivo__campo {
      min-height: var(--altura-md);
      font: var(--fonte-corpo-sm);
      color: var(--cor-texto);
    }

    .erro {
      color: var(--cor-erro);
      font: var(--fonte-corpo-sm);

      p {
        margin: 0;
      }
    }

    .lista-erros,
    .resumo__lista {
      display: grid;
      gap: var(--esp-1);
      margin: 0;
      padding-left: var(--esp-5);
      overflow-wrap: anywhere;
    }

    .resumo {
      padding: var(--esp-4);
      border: 1px solid var(--cor-borda);
      border-radius: var(--raio-md);
      background: var(--cor-superficie-2);
    }

    .resumo__titulo {
      margin: 0;
      font: var(--fonte-h3);
    }

    .resumo__sub {
      margin: 0;
      font: var(--fonte-rotulo);
    }

    .grupo {
      margin: 0;
      overflow-wrap: anywhere;
    }

    .antes {
      color: var(--cor-texto-suave);
    }

    .rodape-modal {
      display: flex;
      flex-wrap: wrap;
      gap: var(--esp-3);
      width: 100%;
    }

    .espaco {
      flex: 1 1 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportarPacoteSdr {
  protected readonly sessao = inject(SessaoService);
  private readonly api = inject(SdrConfigApi);
  private readonly avisos = inject(AvisosService);

  /** Depois de aplicar com sucesso: a tela recarrega a parte aberta. */
  readonly aplicado = output<void>();

  protected readonly iconeArquivo = LucideFileUp;
  protected readonly aberto = signal(false);
  protected readonly texto = signal('');
  protected readonly erroLocal = signal<string | null>(null);
  protected readonly erroApi = signal<ErroApi | null>(null);
  protected readonly resumo = signal<ResumoPacoteSdr | null>(null);
  protected readonly conferindo = signal(false);
  protected readonly aplicando = signal(false);
  protected readonly ocupado = computed(() => this.conferindo() || this.aplicando());
  protected readonly podeAplicar = computed(() => this.resumo() !== null && !this.ocupado());

  protected abrir(): void {
    this.texto.set('');
    this.limparResultado();
    this.aberto.set(true);
  }

  protected fechar(): void {
    if (!this.ocupado()) {
      this.aberto.set(false);
    }
  }

  protected mudouTexto(texto: string): void {
    this.texto.set(texto);
    this.limparResultado();
  }

  protected async escolher(evento: Event): Promise<void> {
    const entrada = evento.target as HTMLInputElement;
    const arquivo = entrada.files?.[0];
    if (!arquivo) {
      return;
    }
    this.limparResultado();
    if (arquivo.size > TAMANHO_MAXIMO_DO_PACOTE) {
      this.erroLocal.set('O arquivo passa de 1 MB.');
      return;
    }
    try {
      this.texto.set(await arquivo.text());
    } catch {
      this.erroLocal.set('Não foi possível ler o arquivo.');
    }
  }

  protected async conferir(): Promise<void> {
    const lido = lerPacote(this.texto());
    this.limparResultado();
    if (lido.erro !== undefined) {
      this.erroLocal.set(lido.erro);
      return;
    }
    this.conferindo.set(true);
    try {
      this.resumo.set(await this.api.previaDoPacote(lido.pacote));
    } catch (falha) {
      this.erroApi.set(erroDaApi(falha));
    } finally {
      this.conferindo.set(false);
    }
  }

  protected async aplicar(): Promise<void> {
    const lido = lerPacote(this.texto());
    if (lido.erro !== undefined || this.resumo() === null) {
      return;
    }
    this.aplicando.set(true);
    this.erroApi.set(null);
    try {
      await this.api.aplicarPacote(lido.pacote);
      this.avisos.sucesso('Pacote aplicado ao SDR com IA.');
      this.aberto.set(false);
      this.aplicado.emit();
    } catch (falha) {
      this.erroApi.set(erroDaApi(falha));
    } finally {
      this.aplicando.set(false);
    }
  }

  protected partes(r: ResumoPacoteSdr): { rotulo: string; itens: ResumoItensPacote }[] {
    return [
      { rotulo: 'Artigos da base de conhecimento', itens: r.artigos },
      { rotulo: 'Critérios de qualificação', itens: r.criterios },
    ];
  }

  protected grupos(itens: ResumoItensPacote): { rotulo: string; nomes: readonly string[] }[] {
    return [
      { rotulo: 'Novos', nomes: itens.novos },
      { rotulo: 'Atualizados', nomes: itens.atualizados },
      { rotulo: 'Inativados', nomes: itens.inativados },
    ].filter((g) => g.nomes.length > 0);
  }

  private limparResultado(): void {
    this.resumo.set(null);
    this.erroApi.set(null);
    this.erroLocal.set(null);
  }
}
