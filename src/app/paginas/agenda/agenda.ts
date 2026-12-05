import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { LucideChevronLeft, LucideChevronRight, LucidePlus } from '@lucide/angular';

import { erroDaApi, type ErroApi } from '../../nucleo/api/erro-api';
import { AvisosService } from '../../nucleo/avisos.service';
import { ConfirmacaoService } from '../../nucleo/confirmacao.service';
import { formatarHora } from '../../nucleo/formatos';
import { SessaoService } from '../../nucleo/sessao/sessao.service';
import { setoresAtivosCarregados } from '../../nucleo/setores/setores';
import { Botao } from '../../ui/botao/botao';
import { BotaoIcone } from '../../ui/botao-icone/botao-icone';
import { CampoData } from '../../ui/campo-data/campo-data';
import { EstadoVazio } from '../../ui/estado-vazio/estado-vazio';
import { Esqueleto } from '../../ui/esqueleto/esqueleto';
import { FiltrosPilula, type OpcaoFiltro } from '../../ui/filtros-pilula/filtros-pilula';
import { GrupoOpcoes, type OpcaoGrupo } from '../../ui/grupo-opcoes/grupo-opcoes';
import { Modal } from '../../ui/modal/modal';
import { Seletor, type OpcaoSeletor } from '../../ui/seletor/seletor';
import { comMaiuscula, TIPOS, TIPOS_DA_AGENDA } from '../atividades/apresentacao';
import {
  AtividadesApi,
  type StatusAtividade,
  type TipoAtividade,
} from '../atividades/atividades.api';
import { CriacaoRapida, type PredefinicaoDeCriacao } from '../atividades/criacao-rapida';
import { DetalheAtividade } from '../atividades/detalhe-atividade';
import {
  AgendaApi,
  type ItemDaAgenda,
  type RespostaDaAgenda,
  type OcupadoGoogle,
  type UsuarioDaAgenda,
} from './agenda.api';
import {
  ALTURA_HORA_REM,
  CORES_DE_PESSOA,
  chaveDoDia,
  dataNoDia,
  faixasSombreadas,
  HORA_ROLAGEM_INICIAL,
  HORAS_DA_REGUA,
  inicioDaSemana,
  inicioDoDia,
  minutosDaPosicao,
  minutosDoDia,
  paraCampoLocal,
  posicaoDoAgora,
  limitarSobreposicao,
  posicionarBlocos,
  type Excedente,
  type FaixaOcupada,
  faixasOcupadas,
  somarDias,
  type BlocoPosicionado,
} from './agenda-calculo';
import { linhasDeConflito } from './conflitos';

export type VisaoDaAgenda = 'dia' | 'semana' | 'lista';

/** Uma coluna da grade: uma pessoa (visão Dia) ou um dia da semana (visão Semana). */
export interface ColunaDaAgenda {
  readonly chave: string;
  readonly titulo: string;
  readonly subtitulo: string | null;
  readonly dia: Date;
  /** Quem é o dono da coluna (Dia, ou Semana com uma só pessoa); `null` com várias pessoas. */
  readonly usuario: UsuarioDaAgenda | null;
  readonly blocos: readonly BlocoDaAgenda[];
  readonly excedentes: readonly Excedente[];
  readonly sombras: readonly { readonly topo: number; readonly altura: number }[];
  /** Horários ocupados no Google (G11): sem título para quem não é o dono. */
  readonly ocupados: readonly FaixaOcupada[];
  readonly agora: number | null;
  readonly hoje: boolean;
}

export interface BlocoDaAgenda extends BlocoPosicionado {
  readonly cor: number;
  readonly nomeDaPessoa: string;
  readonly rotulo: string;
  readonly horario: string;
}

interface DiaDaLista {
  readonly chave: string;
  readonly rotulo: string;
  readonly itens: readonly LinhaDaLista[];
  /** "Maria: 10:00 às 11:00" de cada horário ocupado no Google. */
  readonly ocupados: readonly string[];
}

interface LinhaDaLista {
  readonly item: ItemDaAgenda;
  readonly horario: string;
  readonly nomeDaPessoa: string;
  readonly cor: number;
  readonly rotulo: string;
}

/** Seleção por arraste num horário vazio (minutos desde 00:00). */
interface Selecao {
  readonly coluna: string;
  readonly ancora: number;
  readonly atual: number;
}

const DIA_SEMANA = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' });
const DIA_LONGO = new Intl.DateTimeFormat('pt-BR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
});
const DIA_MES = new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'short' });
const DIA_MES_ANO = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});

const STATUS_ROTULO: Readonly<Record<StatusAtividade, string>> = {
  PENDENTE: 'pendente',
  CONCLUIDA: 'concluída',
  CANCELADA: 'cancelada',
};

/** "ter." → "Ter". */
const curto = (texto: string) => {
  const limpo = texto.replace('.', '');
  return limpo.charAt(0).toLocaleUpperCase('pt-BR') + limpo.slice(1);
};

export function ehCelular(): boolean {
  return typeof window !== 'undefined' && window.innerWidth < 640;
}

/**
 * Agenda dos times (`/agenda`): quem está ocupado e quando. Visão Dia (uma coluna por pessoa),
 * Semana (sete dias; uma pessoa ou várias sobrepostas, cor por pessoa) e Lista (alternativa
 * acessível e a visão do celular). Os horários vêm de `GET /atividades/agenda`; clicar ou arrastar
 * num horário vazio abre a criação de reunião; arrastar um bloco muda o horário (com o aviso de
 * conflito). A grade é CSS grid, sem biblioteca de calendário.
 */
@Component({
  selector: 'app-agenda',
  imports: [
    Botao,
    BotaoIcone,
    CampoData,
    CriacaoRapida,
    DetalheAtividade,
    EstadoVazio,
    Esqueleto,
    FiltrosPilula,
    GrupoOpcoes,
    Modal,
    Seletor,
  ],
  templateUrl: './agenda.html',
  styleUrl: './agenda.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Agenda {
  private readonly api = inject(AgendaApi);
  private readonly atividades = inject(AtividadesApi);
  private readonly sessao = inject(SessaoService);
  private readonly avisos = inject(AvisosService);
  private readonly confirmacao = inject(ConfirmacaoService);

  protected readonly iconeNova = LucidePlus;
  protected readonly iconeAnterior = LucideChevronLeft;
  protected readonly iconeProximo = LucideChevronRight;
  protected readonly alturaHora = `${ALTURA_HORA_REM}rem`;
  protected readonly horas = HORAS_DA_REGUA;
  protected readonly tipos = TIPOS;

  protected readonly opcoesVisao: readonly OpcaoGrupo<VisaoDaAgenda>[] = [
    { valor: 'dia', rotulo: 'Dia' },
    { valor: 'semana', rotulo: 'Semana' },
    { valor: 'lista', rotulo: 'Lista' },
  ];
  protected readonly opcoesTipo: readonly OpcaoFiltro[] = TIPOS_DA_AGENDA.map((tipo) => ({
    id: tipo,
    rotulo: TIPOS[tipo].rotulo,
    icone: TIPOS[tipo].icone,
  }));

  // Estado -----------------------------------------------------------------------------------

  readonly visao = signal<VisaoDaAgenda>(ehCelular() ? 'lista' : 'dia');
  protected readonly dataReferencia = signal(inicioDoDia(new Date()));
  protected readonly agora = signal(new Date());
  protected readonly pessoaIds = signal<readonly string[]>([]);
  protected readonly setorId = signal<string | null>(null);
  protected readonly tiposFiltrados = signal<readonly string[]>([]);
  protected readonly pessoasPossiveis = signal<readonly { id: string; nome: string }[]>([]);

  protected readonly resposta = signal<RespostaDaAgenda | null>(null);
  protected readonly googleIndisponivel = computed(() => !!this.resposta()?.googleIndisponivel);
  protected readonly carregando = signal(true);
  protected readonly falha = signal<ErroApi | null>(null);
  private pedido = 0;

  protected readonly atividadeAberta = signal<string | null>(null);
  protected readonly criacaoAberta = signal(false);
  protected readonly predefinicao = signal<PredefinicaoDeCriacao | null>(null);
  protected readonly selecao = signal<Selecao | null>(null);
  private arraste: { readonly bloco: BlocoDaAgenda; readonly deslocamento: number } | null = null;
  protected readonly movendo = signal(false);

  private readonly grade = viewChild<ElementRef<HTMLElement>>('grade');
  private rolagemFeita = false;

  protected readonly opcoesSetor = computed<readonly OpcaoSeletor<string>[]>(() =>
    setoresAtivosCarregados().map((setor) => ({ valor: setor.chave, rotulo: setor.nome })),
  );
  protected readonly opcoesPessoa = computed<readonly OpcaoFiltro[]>(() =>
    this.pessoasPossiveis().map((pessoa) => ({ id: pessoa.id, rotulo: pessoa.nome })),
  );

  // Período ----------------------------------------------------------------------------------

  protected readonly periodo = computed(() => {
    const referencia = this.dataReferencia();
    if (this.visao() === 'dia') {
      return { de: referencia, ate: somarDias(referencia, 1) };
    }
    const inicio = inicioDaSemana(referencia);
    return { de: inicio, ate: somarDias(inicio, 7) };
  });

  protected readonly rotuloDoPeriodo = computed(() => {
    const { de, ate } = this.periodo();
    if (this.visao() === 'dia') {
      return comMaiuscula(DIA_LONGO.format(de));
    }
    const ultimo = somarDias(ate, -1);
    return `${DIA_MES.format(de)} a ${DIA_MES_ANO.format(ultimo)}`;
  });

  protected readonly dataDoCampo = computed(() => chaveDoDia(this.dataReferencia()));
  protected readonly ehHoje = computed(
    () => chaveDoDia(this.dataReferencia()) === chaveDoDia(this.agora()),
  );

  // Dados em colunas -------------------------------------------------------------------------

  private readonly usuarios = computed(() => this.resposta()?.usuarios ?? []);
  private readonly corDe = computed(
    () => new Map(this.usuarios().map((usuario, indice) => [usuario.id, indice])),
  );
  private readonly nomeDe = computed(
    () => new Map(this.usuarios().map((usuario) => [usuario.id, usuario.nome])),
  );
  /** Com mais de uma pessoa na mesma coluna, o bloco mostra o nome (a cor não basta). */
  protected readonly variasPessoas = computed(
    () => this.visao() === 'semana' && this.usuarios().length > 1,
  );
  protected readonly legenda = computed(() =>
    this.variasPessoas()
      ? this.usuarios().map((usuario, indice) => ({
          nome: usuario.nome,
          cor: indice % CORES_DE_PESSOA.length,
        }))
      : [],
  );

  protected readonly colunas = computed<readonly ColunaDaAgenda[]>(() => {
    const resposta = this.resposta();
    if (!resposta || this.visao() === 'lista') {
      return [];
    }
    const agora = this.agora();
    const todos = resposta.ocupados ?? [];
    const montar = (
      chave: string,
      titulo: string,
      subtitulo: string | null,
      dia: Date,
      usuario: UsuarioDaAgenda | null,
      itens: readonly ItemDaAgenda[],
      ocupados: readonly OcupadoGoogle[],
    ): ColunaDaAgenda => ({
      chave,
      titulo,
      subtitulo,
      dia,
      usuario,
      ...this.limitados(itens, dia),
      sombras:
        usuario || resposta.usuarios.length === 0
          ? faixasSombreadas(usuario?.horarioDeTrabalho, dia)
          : [],
      ocupados: faixasOcupadas(ocupados, dia),
      agora: posicaoDoAgora(agora, dia),
      hoje: chaveDoDia(dia) === chaveDoDia(agora),
    });
    if (this.visao() === 'dia') {
      const dia = this.dataReferencia();
      return resposta.usuarios.map((usuario) =>
        montar(
          usuario.id,
          usuario.nome,
          usuario.nomeSetor ?? usuario.setor ?? null,
          dia,
          usuario,
          resposta.itens.filter((item) => item.responsavelId === usuario.id),
          todos.filter((o) => o.usuarioId === usuario.id),
        ),
      );
    }
    const unico = resposta.usuarios.length === 1 ? resposta.usuarios[0] : null;
    const inicio = inicioDaSemana(this.dataReferencia());
    return Array.from({ length: 7 }, (_, i) => somarDias(inicio, i)).map((dia) =>
      montar(
        chaveDoDia(dia),
        curto(DIA_SEMANA.format(dia)),
        String(dia.getDate()),
        dia,
        unico,
        resposta.itens,
        unico ? todos.filter((o) => o.usuarioId === unico.id) : todos,
      ),
    );
  });

  protected readonly diasDaLista = computed<readonly DiaDaLista[]>(() => {
    const resposta = this.resposta();
    if (!resposta || this.visao() !== 'lista') {
      return [];
    }
    const inicio = this.periodo().de;
    const dias: DiaDaLista[] = [];
    for (let i = 0; i < 7; i += 1) {
      const dia = somarDias(inicio, i);
      const chave = chaveDoDia(dia);
      const itens = resposta.itens
        .filter((item) => chaveDoDia(new Date(item.inicioEm)) === chave)
        .sort((a, b) => a.inicioEm.localeCompare(b.inicioEm))
        .map<LinhaDaLista>((item) => {
          const nomeDaPessoa = this.nomeDe().get(item.responsavelId) ?? '';
          const horario = this.horarioDe(item);
          return {
            item,
            horario,
            nomeDaPessoa,
            cor: this.corDe().get(item.responsavelId) ?? 0,
            rotulo: this.rotuloDoItem(item, nomeDaPessoa, horario),
          };
        });
      const ocupados = faixasOcupadas(resposta.ocupados ?? [], dia).length
        ? (resposta.ocupados ?? [])
            .filter((o) => faixasOcupadas([o], dia).length > 0)
            .sort((a, b) => a.inicioEm.localeCompare(b.inicioEm))
            .map((o) => {
              const pessoa = this.nomeDe().get(o.usuarioId);
              const horario = `${formatarHora(o.inicioEm)} às ${formatarHora(o.fimEm)}`;
              const quando = o.diaInteiro ? 'dia inteiro' : horario;
              return pessoa ? `${pessoa}: ${quando}` : quando;
            })
        : [];
      if (itens.length > 0 || ocupados.length > 0) {
        dias.push({ chave, rotulo: comMaiuscula(DIA_LONGO.format(dia)), itens, ocupados });
      }
    }
    return dias;
  });

  protected readonly vazio = computed(
    () =>
      !!this.resposta() &&
      this.resposta()!.itens.length === 0 &&
      (this.resposta()!.ocupados ?? []).length === 0,
  );

  constructor() {
    const intervalo = setInterval(() => this.agora.set(new Date()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(intervalo));

    void this.atividades
      .responsaveis()
      .then((pessoas) => this.pessoasPossiveis.set(pessoas.map(({ id, nome }) => ({ id, nome }))))
      .catch(() => undefined);

    // Recarrega quando o período ou um filtro muda.
    effect(() => {
      const { de, ate } = this.periodo();
      const consulta = {
        de: de.toISOString(),
        ate: ate.toISOString(),
        usuarioIds: this.pessoaIds(),
        setorId: this.setorId(),
        tipos: this.tiposFiltrados() as readonly TipoAtividade[],
      };
      untracked(() => void this.carregar(consulta, false));
    });

    // Ao desenhar a grade, rola para as 07:00 (uma vez por visão).
    effect(() => {
      const elemento = this.grade()?.nativeElement;
      if (elemento && this.colunas().length > 0 && !this.rolagemFeita) {
        this.rolagemFeita = true;
        const raiz = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
        elemento.scrollTop = HORA_ROLAGEM_INICIAL * ALTURA_HORA_REM * raiz;
      }
    });
  }

  // Dados --------------------------------------------------------------------------------------

  private async carregar(
    consulta: Parameters<AgendaApi['agenda']>[0],
    silencioso: boolean,
  ): Promise<void> {
    const numero = ++this.pedido;
    if (!silencioso) {
      this.carregando.set(true);
    }
    this.falha.set(null);
    try {
      const resposta = await this.api.agenda(consulta);
      if (numero === this.pedido) {
        this.resposta.set(resposta);
      }
    } catch (falha) {
      if (numero === this.pedido) {
        this.falha.set(erroDaApi(falha));
      }
    } finally {
      if (numero === this.pedido) {
        this.carregando.set(false);
      }
    }
  }

  protected recarregar(silencioso = true): Promise<void> {
    const { de, ate } = this.periodo();
    return this.carregar(
      {
        de: de.toISOString(),
        ate: ate.toISOString(),
        usuarioIds: this.pessoaIds(),
        setorId: this.setorId(),
        tipos: this.tiposFiltrados() as readonly TipoAtividade[],
      },
      silencioso,
    );
  }

  protected tentarDeNovo(): void {
    void this.recarregar(false);
  }

  // Navegação e filtros ------------------------------------------------------------------------

  protected escolherVisao(visao: VisaoDaAgenda | null): void {
    if (visao && visao !== this.visao()) {
      this.visao.set(visao);
      this.rolagemFeita = false;
    }
  }

  protected irPara(passo: -1 | 1): void {
    this.dataReferencia.update((data) => somarDias(data, passo * (this.visao() === 'dia' ? 1 : 7)));
  }

  protected irParaHoje(): void {
    this.dataReferencia.set(inicioDoDia(new Date()));
  }

  protected escolherData(valor: string | null): void {
    if (!valor) {
      return;
    }
    const [ano, mes, dia] = valor.split('-').map(Number);
    if (ano && mes && dia) {
      this.dataReferencia.set(new Date(ano, mes - 1, dia));
    }
  }

  protected escolherSetor(chave: string | null): void {
    this.setorId.set(chave);
    // As pessoas escolhidas podem não ser do setor novo: a API decide quem aparece.
    this.pessoaIds.set([]);
  }

  private limitados(itens: readonly ItemDaAgenda[], dia: Date) {
    const { blocos, excedentes } = limitarSobreposicao(
      posicionarBlocos(itens, dia).map((bloco) => this.paraBloco(bloco)),
    );
    return { blocos, excedentes };
  }

  /** Itens escondidos de um "+N", abertos numa lista. */
  protected readonly listaDoExcedente = signal<readonly LinhaDaLista[]>([]);
  protected readonly excedenteAberto = signal(false);

  protected abrirExcedente(excedente: Excedente): void {
    this.listaDoExcedente.set(
      excedente.itens.map((item) => {
        const nomeDaPessoa = this.nomeDe().get(item.responsavelId) ?? '';
        const horario = this.horarioDe(item);
        return {
          item,
          horario,
          nomeDaPessoa,
          cor: this.corDe().get(item.responsavelId) ?? 0,
          rotulo: this.rotuloDoItem(item, nomeDaPessoa, horario),
        };
      }),
    );
    this.excedenteAberto.set(true);
  }

  protected abrirDaLista(item: ItemDaAgenda): void {
    this.excedenteAberto.set(false);
    this.abrirItem(item);
  }

  // Blocos -------------------------------------------------------------------------------------

  private paraBloco(bloco: BlocoPosicionado): BlocoDaAgenda {
    const nomeDaPessoa = this.nomeDe().get(bloco.item.responsavelId) ?? '';
    const horario = this.horarioDe(bloco.item);
    return {
      ...bloco,
      cor: (this.corDe().get(bloco.item.responsavelId) ?? 0) % CORES_DE_PESSOA.length,
      nomeDaPessoa,
      horario,
      rotulo: this.rotuloDoItem(bloco.item, nomeDaPessoa, horario),
    };
  }

  private horarioDe(item: ItemDaAgenda): string {
    return item.tipo === 'REUNIAO'
      ? `${formatarHora(item.inicioEm)} às ${formatarHora(item.fimEm)}`
      : formatarHora(item.inicioEm);
  }

  private rotuloDoItem(item: ItemDaAgenda, pessoa: string, horario: string): string {
    const partes = [
      `${TIPOS[item.tipo].rotulo}: ${item.titulo}`,
      `${DIA_LONGO.format(new Date(item.inicioEm))}, ${horario}`,
      pessoa ? `responsável ${pessoa}` : '',
      item.contato ? `contato ${item.contato.nome}` : '',
      item.negocio ? `negócio ${item.negocio.titulo}` : '',
      STATUS_ROTULO[item.status],
    ];
    return partes.filter(Boolean).join(', ');
  }

  protected primeiroNome(nome: string): string {
    return nome.split(' ')[0] ?? nome;
  }

  protected abrirItem(item: ItemDaAgenda): void {
    this.atividadeAberta.set(item.id);
  }

  protected fecharItem(): void {
    this.atividadeAberta.set(null);
  }

  // Criar num horário vazio ----------------------------------------------------------------------

  private fracaoNaColuna(evento: MouseEvent, coluna: HTMLElement): number {
    const retangulo = coluna.getBoundingClientRect();
    return retangulo.height > 0 ? (evento.clientY - retangulo.top) / retangulo.height : 0;
  }

  protected iniciarSelecao(evento: PointerEvent, coluna: ColunaDaAgenda): void {
    if (evento.button !== 0 || (evento.target as HTMLElement).closest('.bloco')) {
      return;
    }
    const alvo = evento.currentTarget as HTMLElement;
    const minutos = minutosDaPosicao(this.fracaoNaColuna(evento, alvo));
    alvo.setPointerCapture?.(evento.pointerId);
    this.selecao.set({ coluna: coluna.chave, ancora: minutos, atual: minutos });
  }

  protected moverSelecao(evento: PointerEvent, coluna: ColunaDaAgenda): void {
    const atual = this.selecao();
    if (!atual || atual.coluna !== coluna.chave) {
      return;
    }
    const minutos = minutosDaPosicao(
      this.fracaoNaColuna(evento, evento.currentTarget as HTMLElement),
    );
    if (minutos !== atual.atual) {
      this.selecao.set({ ...atual, atual: minutos });
    }
  }

  protected terminarSelecao(evento: PointerEvent, coluna: ColunaDaAgenda): void {
    const atual = this.selecao();
    this.selecao.set(null);
    if (!atual || atual.coluna !== coluna.chave) {
      return;
    }
    (evento.currentTarget as HTMLElement).releasePointerCapture?.(evento.pointerId);
    const inicio = Math.min(atual.ancora, atual.atual);
    // Só um clique: uma hora; arrastando: do primeiro ao último bloco de 30 min marcado.
    const fim =
      atual.ancora === atual.atual ? inicio + 60 : Math.max(atual.ancora, atual.atual) + 30;
    this.abrirCriacao(coluna, inicio, Math.min(fim, 24 * 60 - 1));
  }

  protected cancelarSelecao(): void {
    this.selecao.set(null);
  }

  /** Faixa em % da grade da seleção em andamento (para a coluna dada). */
  protected faixaDaSelecao(coluna: ColunaDaAgenda): { topo: number; altura: number } | null {
    const selecao = this.selecao();
    if (!selecao || selecao.coluna !== coluna.chave) {
      return null;
    }
    const inicio = Math.min(selecao.ancora, selecao.atual);
    const fim = Math.max(selecao.ancora, selecao.atual) + 30;
    return { topo: (inicio / 1440) * 100, altura: ((fim - inicio) / 1440) * 100 };
  }

  protected novaReuniao(): void {
    const colunas = this.colunas();
    const dia =
      this.visao() === 'lista' ? this.dataReferencia() : (colunas[0]?.dia ?? this.dataReferencia());
    const agora = this.agora();
    const hoje = chaveDoDia(dia) === chaveDoDia(agora);
    const inicio = hoje
      ? Math.min(Math.ceil((minutosDoDia(agora) + 1) / 30) * 30, 22 * 60)
      : 9 * 60;
    this.abrirCriacao(colunas[0] ?? null, inicio, inicio + 60, dia);
  }

  private abrirCriacao(
    coluna: ColunaDaAgenda | null,
    inicio: number,
    fim: number,
    diaPadrao?: Date,
  ): void {
    const eu = this.sessao.usuario();
    const dono =
      coluna?.usuario ?? this.usuarios().find((u) => u.id === eu?.id) ?? this.usuarios()[0];
    const responsavelId = dono?.id ?? eu?.id;
    if (!responsavelId) {
      return;
    }
    const dia = coluna?.dia ?? diaPadrao ?? this.dataReferencia();
    const horaFim = dataNoDia(dia, fim);
    this.predefinicao.set({
      inicio: paraCampoLocal(dataNoDia(dia, inicio)),
      fim: `${String(horaFim.getHours()).padStart(2, '0')}:${String(horaFim.getMinutes()).padStart(2, '0')}`,
      responsavelId,
      responsavelNome: dono?.nome ?? eu?.nome ?? '',
    });
    this.criacaoAberta.set(true);
  }

  protected aoCriar(): void {
    this.criacaoAberta.set(false);
    void this.recarregar();
  }

  // Arrastar um bloco para outro horário ---------------------------------------------------------

  protected iniciarArraste(evento: DragEvent, bloco: BlocoDaAgenda): void {
    const alvo = evento.currentTarget as HTMLElement;
    const retangulo = alvo.getBoundingClientRect();
    const duracao = bloco.fim - bloco.inicio;
    const deslocamento =
      retangulo.height > 0 ? ((evento.clientY - retangulo.top) / retangulo.height) * duracao : 0;
    this.arraste = { bloco, deslocamento };
    evento.dataTransfer?.setData('text/plain', bloco.item.id);
    if (evento.dataTransfer) {
      evento.dataTransfer.effectAllowed = 'move';
    }
  }

  protected terminarArraste(): void {
    this.arraste = null;
  }

  protected sobreColuna(evento: DragEvent): void {
    if (this.arraste) {
      evento.preventDefault();
    }
  }

  protected async soltarNaColuna(evento: DragEvent, coluna: ColunaDaAgenda): Promise<void> {
    evento.preventDefault();
    const arraste = this.arraste;
    this.arraste = null;
    if (!arraste || this.movendo()) {
      return;
    }
    const { bloco, deslocamento } = arraste;
    const duracao = bloco.fim - bloco.inicio;
    const fracao = this.fracaoNaColuna(evento, evento.currentTarget as HTMLElement);
    const bruto = fracao * 1440 - deslocamento;
    const inicio = Math.min(Math.max(0, Math.round(bruto / 30) * 30), 1440 - duracao);
    await this.moverItem(bloco.item, coluna.dia, inicio, duracao);
  }

  /** Muda o horário de um item (pré-checagem de conflito para reunião). */
  async moverItem(item: ItemDaAgenda, dia: Date, inicio: number, duracao: number): Promise<void> {
    const novoInicio = dataNoDia(dia, inicio);
    const novoFim = dataNoDia(dia, inicio + duracao);
    if (novoInicio.getTime() === new Date(item.inicioEm).getTime()) {
      return;
    }
    this.movendo.set(true);
    try {
      if (item.tipo === 'REUNIAO') {
        const conflitos = await this.api
          .conflitos({
            responsavelId: item.responsavelId,
            inicioEm: novoInicio.toISOString(),
            fimEm: novoFim.toISOString(),
            ignorarId: item.id,
          })
          .catch(() => []);
        if (conflitos.length > 0) {
          const confirmado = await this.confirmacao.confirmar({
            titulo: 'Esse horário já está ocupado',
            mensagem: `Mover “${item.titulo}” para ${formatarHora(novoInicio)} cria um conflito com:`,
            detalhes: linhasDeConflito(conflitos),
            confirmar: 'Mover mesmo assim',
          });
          if (!confirmado) {
            return;
          }
        }
      }
      await this.atividades.atualizar(
        item.id,
        item.tipo === 'REUNIAO'
          ? { inicioEm: novoInicio.toISOString(), fimEm: novoFim.toISOString() }
          : { venceEm: novoInicio.toISOString() },
      );
      this.avisos.sucesso(`“${item.titulo}” movida para ${formatarHora(novoInicio)}.`, {
        chave: 'agenda-movida',
      });
      await this.recarregar();
    } catch (falha) {
      this.avisos.erro(erroDaApi(falha));
    } finally {
      this.movendo.set(false);
    }
  }
}
