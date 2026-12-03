import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { LucidePlus, LucideRefreshCw, LucideSparkles } from '@lucide/angular';

import { erroDaApi } from '../../nucleo/api/erro-api';
import { formatarData } from '../../nucleo/formatos';
import { podeProspectarComIa } from '../../nucleo/sessao/perfil';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { Botao } from '../../ui/botao/botao';
import { EstadoVazio } from '../../ui/estado-vazio/estado-vazio';
import { FiltrosPilula, type OpcaoFiltro } from '../../ui/filtros-pilula/filtros-pilula';
import { Paginacao } from '../../ui/paginacao/paginacao';
import { Selo } from '../../ui/selo/selo';
import { CelulaTabela } from '../../ui/tabela/celula-tabela';
import { type ColunaTabela, Tabela } from '../../ui/tabela/tabela';
import { BarraProgresso } from '../disparos/barra-progresso';
import { JanelaProspeccaoLote } from './janela-prospeccao-lote';
import { ProspeccaoApi } from './prospeccao.api';
import {
  type ConsultaProspeccoes,
  progressoDaProspeccao,
  ROTULO_STATUS_PROSPECCAO,
  type ResumoProspeccao,
  STATUS_PROSPECCAO,
  type StatusProspeccao,
  VARIANTE_STATUS_PROSPECCAO,
} from './prospeccao.tipos';

const OPCOES_STATUS: readonly OpcaoFiltro[] = STATUS_PROSPECCAO.map((id) => ({
  id,
  rotulo: ROTULO_STATUS_PROSPECCAO[id],
}));

const COLUNAS: readonly ColunaTabela[] = [
  { id: 'nome', rotulo: 'Prospecção', noCartao: 'titulo' },
  { id: 'status', rotulo: 'Situação' },
  { id: 'andamento', rotulo: 'Enviados', largura: '14rem' },
  { id: 'responderam', rotulo: 'Responderam', alinhar: 'fim' },
  { id: 'qualificados', rotulo: 'Qualificados', alinhar: 'fim' },
  { id: 'criadaPor', rotulo: 'Criada por' },
];

/**
 * Prospecção com IA (`/prospeccao`, R31.27): as prospecções em lote — nome, canal, situação,
 * enviados do total, quem respondeu, qualificados e quem criou — e "Nova prospecção" (o público é
 * um segmento, como nos Disparos). Vale para o Admin, o C-level (só vê) e os líderes.
 */
@Component({
  selector: 'app-prospeccao',
  imports: [
    BarraProgresso,
    Botao,
    CelulaTabela,
    EstadoVazio,
    FiltrosPilula,
    JanelaProspeccaoLote,
    Paginacao,
    Selo,
    Tabela,
  ],
  template: `
    <header class="cabecalho">
      <div class="cabecalho__linha">
        <h1 class="texto-display">Prospecção com IA</h1>
        @if (podeCriar()) {
          <button
            appBotao
            type="button"
            variante="destaque"
            [icone]="icones.novo"
            (click)="janelaNova.set(true)"
          >
            Nova prospecção
          </button>
        }
      </div>
      <p class="cabecalho__frase">
        O SDR com IA começa a conversa com contatos da base, no ritmo certo para o número do
        WhatsApp não ser bloqueado. Quando o contato responde, a IA qualifica e passa para a equipe.
      </p>
    </header>

    <app-filtros-pilula
      rotulo="Situação"
      multipla
      [opcoes]="opcoesStatus"
      [selecionados]="consulta().status"
      (selecionadosChange)="mudarStatus($event)"
    />

    <p class="resultado" aria-live="polite">{{ resultado() }}</p>

    @if (erro(); as falha) {
      @if (falha.ehSemPermissao) {
        <app-estado-vazio
          variante="sem-acesso"
          titulo="Você não tem acesso à Prospecção com IA"
          texto="Só o Admin, a diretoria e os líderes usam esta tela."
        />
      } @else {
        <app-estado-vazio
          variante="erro"
          [falha]="falha"
          titulo="Não conseguimos carregar as prospecções"
          [texto]="falha.resumo"
          [codigo]="falha.requisicaoId"
        >
          <button
            appBotao
            type="button"
            variante="invertido"
            [icone]="icones.tentar"
            (click)="dados.reload()"
          >
            Tentar de novo
          </button>
        </app-estado-vazio>
      }
    } @else {
      <app-tabela
        rotulo="Prospecções"
        [colunas]="colunas"
        [linhas]="itens()"
        [carregando]="dados.isLoading() && !dados.hasValue()"
        [linhasEsqueleto]="6"
        [link]="linkDaProspeccao"
      >
        <ng-template appCelula="nome" [appCelulaDe]="itens()" let-p>
          <span class="nome">
            <span class="nome__titulo">{{ p.nome }}</span>
            <span class="nome__sub">{{ p.canal.nome }}</span>
          </span>
        </ng-template>
        <ng-template appCelula="status" [appCelulaDe]="itens()" let-p>
          <app-selo ponto [variante]="varianteStatus[p.status]">
            {{ rotuloStatus[p.status] }}
          </app-selo>
        </ng-template>
        <ng-template appCelula="andamento" [appCelulaDe]="itens()" let-p>
          <span class="andamento">
            <app-barra-progresso [valor]="progresso(p)" [rotulo]="'Andamento de ' + p.nome" />
            <span class="andamento__texto">{{ p.enviados }} de {{ p.total }}</span>
          </span>
        </ng-template>
        <ng-template appCelula="responderam" [appCelulaDe]="itens()" let-p>
          <span class="numeros">{{ p.responderam }}</span>
        </ng-template>
        <ng-template appCelula="qualificados" [appCelulaDe]="itens()" let-p>
          <span class="numeros">{{ p.qualificados }}</span>
        </ng-template>
        <ng-template appCelula="criadaPor" [appCelulaDe]="itens()" let-p>
          {{ p.criadaPor?.nome ?? '—' }}
          <span class="nome__sub">· {{ data(p.criadoEm) }}</span>
        </ng-template>

        @if (filtrando()) {
          <app-estado-vazio
            tabela-vazio
            compacto
            variante="busca"
            titulo="Nenhuma prospecção com esses filtros"
            texto="Tire um filtro para ver mais prospecções."
          >
            <button appBotao type="button" variante="contorno" tamanho="sm" (click)="limpar()">
              Limpar filtros
            </button>
          </app-estado-vazio>
        } @else {
          <app-estado-vazio
            tabela-vazio
            compacto
            titulo="Nenhuma prospecção ainda"
            texto="Crie uma pelo botão acima, ou marque contatos na lista de Contatos e use “Prospectar com a IA”."
          >
            @if (podeCriar()) {
              <button
                appBotao
                type="button"
                variante="invertido"
                tamanho="sm"
                [icone]="icones.ia"
                (click)="janelaNova.set(true)"
              >
                Nova prospecção
              </button>
            }
          </app-estado-vazio>
        }
      </app-tabela>

      @if (total() > 0) {
        <app-paginacao
          rotulo="Paginação das prospecções"
          [total]="total()"
          [pagina]="consulta().pagina"
          (paginaChange)="mudar({ pagina: $event })"
          [porPagina]="consulta().porPagina"
          (porPaginaChange)="mudar({ porPagina: $event, pagina: 1 })"
        />
      }
    }

    @if (janelaNova()) {
      <app-janela-prospeccao-lote
        porSegmento
        (fechado)="janelaNova.set(false)"
        (criada)="aoCriar($event)"
      />
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--esp-4);
      max-width: var(--largura-pagina, 1600px);
      min-width: 0;
    }

    .cabecalho {
      display: grid;
      gap: var(--esp-3);
    }

    .cabecalho__linha {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: var(--esp-3) var(--esp-4);
    }

    .cabecalho__frase {
      max-width: 60ch;
      color: var(--cor-texto-suave);
      font: var(--fonte-lead);
    }

    .resultado {
      min-height: 1.25rem;
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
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
    .andamento__texto {
      color: var(--cor-texto-suave);
      font: var(--fonte-corpo-sm);
    }

    .andamento {
      display: grid;
      gap: var(--esp-1);
      min-width: 0;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Prospeccao {
  private readonly api = inject(ProspeccaoApi);
  private readonly sessao = inject(SessaoService);
  private readonly router = inject(Router);

  protected readonly icones = { novo: LucidePlus, tentar: LucideRefreshCw, ia: LucideSparkles };
  protected readonly colunas = COLUNAS;
  protected readonly opcoesStatus = OPCOES_STATUS;
  protected readonly rotuloStatus = ROTULO_STATUS_PROSPECCAO;
  protected readonly varianteStatus = VARIANTE_STATUS_PROSPECCAO;
  protected readonly progresso = progressoDaProspeccao;
  protected readonly data = formatarData;

  protected readonly consulta = signal<ConsultaProspeccoes>({
    pagina: 1,
    porPagina: 20,
    status: [],
  });
  protected readonly janelaNova = signal(false);
  protected readonly podeCriar = computed(() => this.sessao.permite(podeProspectarComIa));

  protected readonly dados = resource({
    params: () => this.consulta(),
    loader: ({ params }) => this.api.listar(params),
  });
  protected readonly itens = computed<readonly ResumoProspeccao[]>(() =>
    this.dados.hasValue() ? this.dados.value().itens : [],
  );
  protected readonly total = computed(() => (this.dados.hasValue() ? this.dados.value().total : 0));
  protected readonly erro = computed(() => {
    const falha = this.dados.error();
    return falha ? erroDaApi(falha) : null;
  });
  protected readonly filtrando = computed(() => this.consulta().status.length > 0);
  protected readonly resultado = computed(() => {
    if (!this.dados.hasValue()) {
      return '';
    }
    const total = this.dados.value().total;
    return `${total.toLocaleString('pt-BR')} ${total === 1 ? 'prospecção' : 'prospecções'}`;
  });

  protected readonly linkDaProspeccao = (p: ResumoProspeccao) => ['/prospeccao', p.id];

  protected mudar(mudanca: Partial<ConsultaProspeccoes>): void {
    this.consulta.update((atual) => ({ ...atual, ...mudanca }));
  }

  protected mudarStatus(status: readonly string[]): void {
    this.mudar({ status: status as readonly StatusProspeccao[], pagina: 1 });
  }

  protected limpar(): void {
    this.mudar({ status: [], pagina: 1 });
  }

  protected aoCriar(prospeccao: ResumoProspeccao): void {
    this.janelaNova.set(false);
    void this.router.navigate(['/prospeccao', prospeccao.id]);
  }
}
