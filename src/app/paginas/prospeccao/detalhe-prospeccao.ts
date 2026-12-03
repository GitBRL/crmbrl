import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  resource,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  LucideArrowLeft,
  LucidePause,
  LucidePlay,
  LucideRefreshCw,
  LucideX,
} from '@lucide/angular';

import { erroDaApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { ConfirmacaoService } from '../../nucleo/confirmacao.service';
import { formatarDataHora } from '../../nucleo/formatos';
import { podeProspectarComIa } from '../../nucleo/sessao/perfil';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { ROTULO_SITUACAO, VARIANTE_SITUACAO } from '../../nucleo/sdr/sdr.apresentacao';
import { SeloTemperatura } from '../../nucleo/sdr/selo-temperatura';
import { Botao } from '../../ui/botao/botao';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { EstadoVazio } from '../../ui/estado-vazio/estado-vazio';
import { Paginacao } from '../../ui/paginacao/paginacao';
import { Selo } from '../../ui/selo/selo';
import { CelulaTabela } from '../../ui/tabela/celula-tabela';
import { type ColunaTabela, Tabela } from '../../ui/tabela/tabela';
import { BarraProgresso } from '../disparos/barra-progresso';
import { ProspeccaoApi } from './prospeccao.api';
import {
  type AcaoProspeccao,
  type ItemProspeccao,
  acoesDaProspeccao,
  progressoDaProspeccao,
  ROTULO_STATUS_ITEM,
  ROTULO_STATUS_PROSPECCAO,
  rotuloDoMotivo,
  VARIANTE_STATUS_ITEM,
  VARIANTE_STATUS_PROSPECCAO,
} from './prospeccao.tipos';

const COLUNAS: readonly ColunaTabela[] = [
  { id: 'contato', rotulo: 'Contato', noCartao: 'titulo' },
  { id: 'status', rotulo: 'Situação' },
  { id: 'motivo', rotulo: 'Motivo' },
  { id: 'enviadoEm', rotulo: 'Enviado em' },
  { id: 'respondeu', rotulo: 'Respondeu' },
  { id: 'sdr', rotulo: 'SDR' },
  { id: 'conversa', rotulo: 'Conversa', rotuloOculto: true, alinhar: 'fim' },
];

/**
 * Detalhe de uma prospecção (`/prospeccao/:id`, R31.27): barra de progresso, contagens, os itens
 * (contato, situação, motivo, enviado em, respondeu, situação e temperatura do SDR, conversa) e as
 * ações pausar, retomar e cancelar (o cancelamento pede confirmação).
 */
@Component({
  selector: 'app-detalhe-prospeccao',
  imports: [
    BarraProgresso,
    Botao,
    CelulaTabela,
    Esqueleto,
    EstadoVazio,
    LucideArrowLeft,
    Paginacao,
    RouterLink,
    Selo,
    SeloTemperatura,
    Tabela,
  ],
  template: `
    <a class="voltar" routerLink="/prospeccao">
      <svg lucideArrowLeft [size]="16" aria-hidden="true"></svg>
      Prospecção com IA
    </a>

    @if (erro(); as falha) {
      <app-estado-vazio
        variante="erro"
        [falha]="falha"
        [titulo]="
          falha.ehNaoEncontrado
            ? 'Prospecção não encontrada'
            : 'Não conseguimos carregar a prospecção'
        "
        [texto]="falha.resumo"
        [codigo]="falha.requisicaoId"
      >
        <button appBotao type="button" variante="invertido" (click)="dados.reload()">
          Tentar de novo
        </button>
      </app-estado-vazio>
    } @else if (detalhe(); as p) {
      <header class="cabecalho">
        <div class="cabecalho__linha">
          <h1 class="texto-display">{{ p.nome }}</h1>
          <app-selo ponto [variante]="varianteStatus[p.status]">
            {{ rotuloStatus[p.status] }}
          </app-selo>
        </div>
        <p class="cabecalho__frase">
          {{ p.canal.nome }} · criada por {{ p.criadaPor?.nome ?? '—' }} em
          {{ dataHora(p.criadoEm) }}
        </p>
        <p class="cabecalho__objetivo"><strong>Objetivo:</strong> {{ p.objetivo }}</p>
        @if (p.status === 'PAUSADA' && p.pausaMotivo) {
          <p class="cabecalho__pausa" role="status" data-teste="pausa-motivo">
            <strong>Pausada:</strong> {{ p.pausaMotivo }}
          </p>
        }
        @if (p.proximoEnvioEm && p.status === 'EM_ANDAMENTO') {
          <p class="cabecalho__frase" data-teste="proximo-envio">
            Próximo envio: {{ dataHora(p.proximoEnvioEm) }}
          </p>
        }
        <div class="acoes">
          <button
            appBotao
            type="button"
            variante="contorno"
            tamanho="sm"
            [icone]="icones.atualizar"
            [carregando]="dados.isLoading()"
            (click)="dados.reload()"
          >
            Atualizar
          </button>
          @if (podeAgir()) {
            @if (pausavel()) {
              <button
                appBotao
                type="button"
                variante="contorno"
                tamanho="sm"
                [icone]="icones.pausar"
                [disabled]="agindo()"
                (click)="agir('pausar')"
              >
                Pausar
              </button>
            }
            @if (retomavel()) {
              <button
                appBotao
                type="button"
                variante="invertido"
                tamanho="sm"
                [icone]="icones.retomar"
                [disabled]="agindo()"
                (click)="agir('retomar')"
              >
                Retomar
              </button>
            }
            @if (cancelavel()) {
              <button
                appBotao
                type="button"
                variante="contorno"
                tamanho="sm"
                [icone]="icones.cancelar"
                [disabled]="agindo()"
                (click)="cancelar()"
              >
                Cancelar prospecção
              </button>
            }
          }
        </div>
      </header>

      <section class="andamento" aria-label="Andamento">
        <app-barra-progresso [valor]="progresso()" [rotulo]="'Andamento de ' + p.nome" />
        <p class="andamento__texto" data-teste="contagens">
          {{ progresso() }}% · {{ p.enviados }} de {{ p.total }} enviados · {{ p.responderam }}
          {{ p.responderam === 1 ? 'respondeu' : 'responderam' }} · {{ p.qualificados }}
          {{ p.qualificados === 1 ? 'qualificado' : 'qualificados' }}
        </p>
      </section>

      <app-tabela
        rotulo="Contatos da prospecção"
        [colunas]="colunas"
        [linhas]="itens()"
        [carregando]="dados.isLoading() && !dados.hasValue()"
        [linhasEsqueleto]="6"
        [link]="linkDoContato"
      >
        <ng-template appCelula="contato" [appCelulaDe]="itens()" let-i>
          <span class="nome">
            <span class="nome__titulo">{{ i.contato.nome }}</span>
            @if (i.contato.telefone) {
              <span class="nome__sub numeros">{{ i.contato.telefone }}</span>
            }
          </span>
        </ng-template>
        <ng-template appCelula="status" [appCelulaDe]="itens()" let-i>
          <app-selo ponto [variante]="varianteItem[i.status]">{{ rotuloItem[i.status] }}</app-selo>
        </ng-template>
        <ng-template appCelula="motivo" [appCelulaDe]="itens()" let-i>
          @if (i.motivo) {
            {{ motivo(i.motivo, i.rotuloMotivo) }}
          } @else {
            <span class="vazio">—</span>
          }
        </ng-template>
        <ng-template appCelula="enviadoEm" [appCelulaDe]="itens()" let-i>
          @if (i.enviadoEm) {
            {{ dataHora(i.enviadoEm) }}
          } @else {
            <span class="vazio">—</span>
          }
        </ng-template>
        <ng-template appCelula="respondeu" [appCelulaDe]="itens()" let-i>
          @if (i.status === 'ENVIADO') {
            {{ i.respondeu ? 'Sim' : 'Não' }}
          } @else {
            <span class="vazio">—</span>
          }
        </ng-template>
        <ng-template appCelula="sdr" [appCelulaDe]="itens()" let-i>
          @if (i.situacaoSdr) {
            <span class="sdr">
              <app-selo tamanho="sm" [variante]="varianteSituacao[i.situacaoSdr]">
                {{ rotuloSituacao[i.situacaoSdr] }}
              </app-selo>
              <app-selo-temperatura [temperatura]="i.temperatura" [nota]="i.nota" tamanho="sm" />
            </span>
          } @else {
            <span class="vazio">—</span>
          }
        </ng-template>
        <ng-template appCelula="conversa" [appCelulaDe]="itens()" let-i>
          @if (i.conversaId) {
            <a
              appBotao
              variante="contorno"
              tamanho="sm"
              [routerLink]="['/atendimento', i.conversaId]"
              [attr.aria-label]="'Abrir a conversa com ' + i.contato.nome"
            >
              Conversa
            </a>
          }
        </ng-template>
        <app-estado-vazio
          tabela-vazio
          compacto
          titulo="Nenhum contato nesta prospecção"
          texto="Os contatos aparecem aqui assim que a prospecção é montada."
        />
      </app-tabela>

      @if (p.itens.total > 0) {
        <app-paginacao
          rotulo="Paginação dos contatos"
          [total]="p.itens.total"
          [pagina]="pagina()"
          (paginaChange)="pagina.set($event)"
          [porPagina]="porPagina()"
          (porPaginaChange)="mudarPorPagina($event)"
        />
      }
    } @else {
      <p class="visualmente-oculto" role="status">Carregando a prospecção…</p>
      <app-esqueleto [linhas]="4" />
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--esp-4);
      max-width: var(--largura-pagina, 1600px);
      min-width: 0;
    }

    .voltar {
      display: inline-flex;
      align-items: center;
      gap: var(--esp-1);
      width: fit-content;
      color: var(--cor-texto-suave);
      font: var(--fonte-rotulo);
      text-decoration: none;
    }

    .cabecalho {
      display: grid;
      gap: var(--esp-2);
    }

    .cabecalho__linha,
    .acoes {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--esp-2) var(--esp-4);
    }

    .cabecalho__pausa {
      margin: 0;
      padding: var(--esp-2) var(--esp-3);
      border: 1px solid var(--cor-borda-forte);
      border-radius: var(--raio-md);
      background: var(--cor-superficie-2);
      font: var(--fonte-corpo-sm);
      overflow-wrap: anywhere;
    }

    .cabecalho__frase,
    .cabecalho__objetivo,
    .andamento__texto {
      margin: 0;
      max-width: 70ch;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
      overflow-wrap: anywhere;
    }

    .andamento {
      display: grid;
      gap: var(--esp-2);
    }

    .nome {
      display: grid;
      min-width: 0;
    }

    .nome__titulo {
      font-weight: 600;
      overflow-wrap: anywhere;
    }

    .nome__sub,
    .vazio {
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .sdr {
      display: inline-flex;
      flex-wrap: wrap;
      gap: var(--esp-1);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DetalheProspeccaoPagina {
  readonly id = input.required<string>();

  private readonly api = inject(ProspeccaoApi);
  private readonly sessao = inject(SessaoService);
  private readonly confirmacao = inject(ConfirmacaoService);
  private readonly avisos = inject(AvisosService);

  protected readonly icones = {
    atualizar: LucideRefreshCw,
    pausar: LucidePause,
    retomar: LucidePlay,
    cancelar: LucideX,
  };
  protected readonly colunas = COLUNAS;
  protected readonly rotuloStatus = ROTULO_STATUS_PROSPECCAO;
  protected readonly varianteStatus = VARIANTE_STATUS_PROSPECCAO;
  protected readonly rotuloItem = ROTULO_STATUS_ITEM;
  protected readonly varianteItem = VARIANTE_STATUS_ITEM;
  protected readonly rotuloSituacao = ROTULO_SITUACAO;
  protected readonly varianteSituacao = VARIANTE_SITUACAO;
  protected readonly dataHora = formatarDataHora;
  protected readonly motivo = rotuloDoMotivo;

  protected readonly pagina = signal(1);
  protected readonly porPagina = signal(20);
  protected readonly agindo = signal(false);

  protected readonly dados = resource({
    params: () => ({ id: this.id(), pagina: this.pagina(), porPagina: this.porPagina() }),
    loader: ({ params }) => this.api.detalhar(params.id, params.pagina, params.porPagina),
  });
  protected readonly detalhe = computed(() => (this.dados.hasValue() ? this.dados.value() : null));
  protected readonly itens = computed<readonly ItemProspeccao[]>(
    () => this.detalhe()?.itens.itens ?? [],
  );
  protected readonly erro = computed(() => {
    const falha = this.dados.error();
    return falha ? erroDaApi(falha) : null;
  });
  protected readonly progresso = computed(() => {
    const p = this.detalhe();
    return p ? progressoDaProspeccao(p) : 0;
  });
  protected readonly podeAgir = computed(() => this.sessao.permite(podeProspectarComIa));
  protected readonly pausavel = computed(() => {
    const p = this.detalhe();
    return !!p && acoesDaProspeccao(p).pausar;
  });
  protected readonly retomavel = computed(() => {
    const p = this.detalhe();
    return !!p && acoesDaProspeccao(p).retomar;
  });
  protected readonly cancelavel = computed(() => {
    const p = this.detalhe();
    return !!p && acoesDaProspeccao(p).cancelar;
  });

  protected readonly linkDoContato = (item: ItemProspeccao) => ['/contatos', item.contato.id];

  protected mudarPorPagina(porPagina: number): void {
    this.porPagina.set(porPagina);
    this.pagina.set(1);
  }

  protected async cancelar(): Promise<void> {
    const p = this.detalhe();
    if (!p) {
      return;
    }
    const pendentes = p.pendentes;
    const ok = await this.confirmacao.confirmar({
      titulo: `Cancelar a prospecção “${p.nome}”?`,
      mensagem:
        'A IA para de enviar agora e os contatos que ainda estão na fila ficam como cancelados. ' +
        'Quem já recebeu a mensagem continua na conversa com a IA. Isso não pode ser desfeito.',
      detalhes:
        pendentes !== undefined ? [`${pendentes} contatos na fila serão cancelados`] : undefined,
      confirmar: 'Cancelar prospecção',
      cancelar: 'Voltar',
      perigo: true,
      executar: () => this.api.agir(p.id, 'cancelar'),
    });
    if (ok) {
      this.avisos.sucesso('Prospecção cancelada.', { chave: 'prospeccao-acao' });
      this.dados.reload();
    }
  }

  protected async agir(acao: Exclude<AcaoProspeccao, 'cancelar'>): Promise<void> {
    const p = this.detalhe();
    if (!p || this.agindo()) {
      return;
    }
    this.agindo.set(true);
    try {
      await this.api.agir(p.id, acao);
      this.avisos.sucesso(acao === 'pausar' ? 'Prospecção pausada.' : 'Prospecção retomada.', {
        chave: 'prospeccao-acao',
      });
      this.dados.reload();
    } catch (falha) {
      this.avisos.erro(falha);
    } finally {
      this.agindo.set(false);
    }
  }
}
