import type { HorarioDeTrabalho, ItemDaAgenda, OcupadoGoogle } from './agenda.api';

/**
 * Cálculos puros da grade da agenda (sem Angular): posição e altura dos blocos, colunas para
 * os que se sobrepõem, horas fora do horário de trabalho e os dias de cada visão. Tudo no
 * horário local do navegador, como o resto das atividades.
 */

/** A grade cobre o dia inteiro; a tela abre rolada para as 06:30, deixando o rótulo das 07:00 visível sob o cabeçalho. */
export const HORA_INICIAL = 0;
export const HORA_FINAL = 24;
export const HORA_ROLAGEM_INICIAL = 6.5;
/** Altura de uma hora na grade, em rem (30 min = metade). */
export const ALTURA_HORA_REM = 3.5;
export const MINUTOS_POR_BLOCO = 30;
export const MAXIMO_DIAS_API = 42;

export const HORARIO_PADRAO: HorarioDeTrabalho = {
  fusoHorario: 'America/Sao_Paulo',
  dias: Object.fromEntries(
    ['1', '2', '3', '4', '5'].map((dia) => [dia, [{ inicio: '08:00', fim: '18:00' }]]),
  ),
};

export function inicioDoDia(data: Date): Date {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate());
}

export function somarDias(data: Date, dias: number): Date {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate() + dias);
}

/** Segunda-feira da semana da data. */
export function inicioDaSemana(data: Date): Date {
  return somarDias(inicioDoDia(data), -((data.getDay() + 6) % 7));
}

/** "2026-12-04" no horário local. */
export function chaveDoDia(data: Date): string {
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${data.getFullYear()}-${dois(data.getMonth() + 1)}-${dois(data.getDate())}`;
}

export function minutosDoDia(data: Date): number {
  return data.getHours() * 60 + data.getMinutes();
}

export function noMesmoDia(a: Date, b: Date): boolean {
  return chaveDoDia(a) === chaveDoDia(b);
}

export interface BlocoPosicionado {
  readonly item: ItemDaAgenda;
  /** Minutos desde 00:00, já recortados à grade. */
  readonly inicio: number;
  readonly fim: number;
  /** Coluna dentro do grupo de sobreposição (0…colunas-1). */
  readonly coluna: number;
  readonly colunas: number;
  /** Índice do grupo de sobreposição no dia. */
  readonly grupo: number;
  /** Percentuais da altura da grade (de HORA_INICIAL a HORA_FINAL). */
  readonly topo: number;
  readonly altura: number;
}

const GRADE_INICIO = HORA_INICIAL * 60;
const GRADE_FIM = HORA_FINAL * 60;
/** Altura mínima de um bloco (para a ligação de 30 min continuar clicável). */
const MINIMO_MIN = 25;

/**
 * Posiciona os itens de UM dia numa coluna: topo e altura em % da grade e, para os que se
 * sobrepõem, a coluna de cada um (lado a lado).
 */
export function posicionarBlocos(
  itens: readonly ItemDaAgenda[],
  dia: Date,
): readonly BlocoPosicionado[] {
  const chave = chaveDoDia(dia);
  const total = GRADE_FIM - GRADE_INICIO;
  const base = itens
    .map((item) => {
      const inicioData = new Date(item.inicioEm);
      const fimData = new Date(item.fimEm);
      if (chaveDoDia(inicioData) !== chave) {
        return null;
      }
      const inicioReal = minutosDoDia(inicioData);
      let fimReal = noMesmoDia(inicioData, fimData) ? minutosDoDia(fimData) : 24 * 60;
      fimReal = Math.max(fimReal, inicioReal + MINIMO_MIN);
      const inicio = Math.max(inicioReal, GRADE_INICIO);
      const fim = Math.min(fimReal, GRADE_FIM);
      return fim > inicio ? { item, inicio, fim } : null;
    })
    .filter((bloco): bloco is { item: ItemDaAgenda; inicio: number; fim: number } => !!bloco)
    .sort((a, b) => a.inicio - b.inicio || b.fim - a.fim);

  const resultado: BlocoPosicionado[] = [];
  let grupo: { item: ItemDaAgenda; inicio: number; fim: number; coluna: number }[] = [];
  let fimDoGrupo = -1;
  let numeroDoGrupo = 0;
  const fechar = () => {
    const colunas = Math.max(1, ...grupo.map((b) => b.coluna + 1));
    for (const b of grupo) {
      resultado.push({
        ...b,
        colunas,
        grupo: numeroDoGrupo,
        topo: ((b.inicio - GRADE_INICIO) / total) * 100,
        altura: ((b.fim - b.inicio) / total) * 100,
      });
    }
    grupo = [];
    numeroDoGrupo += 1;
  };
  for (const bloco of base) {
    if (grupo.length > 0 && bloco.inicio >= fimDoGrupo) {
      fechar();
      fimDoGrupo = -1;
    }
    const ocupadas = new Set(grupo.filter((g) => g.fim > bloco.inicio).map((g) => g.coluna));
    let coluna = 0;
    while (ocupadas.has(coluna)) {
      coluna += 1;
    }
    grupo.push({ ...bloco, coluna });
    fimDoGrupo = Math.max(fimDoGrupo, bloco.fim);
  }
  fechar();
  return resultado;
}

/** Quantos blocos lado a lado cabem num grupo de sobreposição (o último espaço vira "+N"). */
export const MAXIMO_LADO_A_LADO = 3;

export interface Excedente {
  readonly grupo: number;
  /** Quantos itens ficaram escondidos. */
  readonly quantidade: number;
  readonly itens: readonly ItemDaAgenda[];
  readonly coluna: number;
  readonly colunas: number;
  readonly topo: number;
  readonly altura: number;
}

/**
 * Limita a `maximo` os blocos lado a lado: nos grupos maiores, ficam os `maximo - 1` primeiros
 * e o último espaço vira um indicador "+N" que cobre o horário todo do grupo.
 */
export function limitarSobreposicao<T extends BlocoPosicionado>(
  blocos: readonly T[],
  maximo = MAXIMO_LADO_A_LADO,
): { readonly blocos: readonly T[]; readonly excedentes: readonly Excedente[] } {
  const visiveis: T[] = [];
  const escondidos = new Map<number, T[]>();
  for (const bloco of blocos) {
    if (bloco.colunas <= maximo) {
      visiveis.push(bloco);
    } else if (bloco.coluna < maximo - 1) {
      visiveis.push({ ...bloco, colunas: maximo });
    } else {
      escondidos.set(bloco.grupo, [...(escondidos.get(bloco.grupo) ?? []), bloco]);
    }
  }
  const excedentes = [...escondidos.entries()].map(([grupo, lista]) => {
    const todos = blocos.filter((b) => b.grupo === grupo);
    const inicio = Math.min(...todos.map((b) => b.inicio));
    const fim = Math.max(...todos.map((b) => b.fim));
    const topo = Math.min(...todos.map((b) => b.topo));
    return {
      grupo,
      quantidade: lista.length,
      itens: lista.map((b) => b.item),
      coluna: maximo - 1,
      colunas: maximo,
      topo,
      altura: ((fim - inicio) / 1440) * 100,
    };
  });
  return { blocos: visiveis, excedentes };
}

/** Faixas (minutos desde 00:00) de trabalho da pessoa naquele dia da semana. */
export function faixasDeTrabalho(
  horario: HorarioDeTrabalho | null | undefined,
  dia: Date,
): readonly { readonly inicio: number; readonly fim: number }[] {
  const dias = (horario ?? HORARIO_PADRAO).dias;
  const intervalos = dias[String(dia.getDay()) as keyof typeof dias] ?? [];
  return intervalos
    .map((i) => ({ inicio: paraMinutos(i.inicio), fim: paraMinutos(i.fim) }))
    .filter((f) => f.fim > f.inicio);
}

function paraMinutos(hora: string): number {
  const [h, m] = hora.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

/**
 * Faixas FORA do horário de trabalho dentro da grade, em % da altura (para sombrear).
 * Dia sem expediente: a grade toda.
 */
export function faixasSombreadas(
  horario: HorarioDeTrabalho | null | undefined,
  dia: Date,
): readonly { readonly topo: number; readonly altura: number }[] {
  const total = GRADE_FIM - GRADE_INICIO;
  const trabalho = [...faixasDeTrabalho(horario, dia)].sort((a, b) => a.inicio - b.inicio);
  const sombras: { inicio: number; fim: number }[] = [];
  let cursor = GRADE_INICIO;
  for (const faixa of trabalho) {
    const inicio = Math.max(faixa.inicio, GRADE_INICIO);
    const fim = Math.min(faixa.fim, GRADE_FIM);
    if (fim <= GRADE_INICIO || inicio >= GRADE_FIM) {
      continue;
    }
    if (inicio > cursor) {
      sombras.push({ inicio: cursor, fim: inicio });
    }
    cursor = Math.max(cursor, fim);
  }
  if (cursor < GRADE_FIM) {
    sombras.push({ inicio: cursor, fim: GRADE_FIM });
  }
  return sombras.map((s) => ({
    topo: ((s.inicio - GRADE_INICIO) / total) * 100,
    altura: ((s.fim - s.inicio) / total) * 100,
  }));
}

export interface FaixaOcupada {
  readonly topo: number;
  readonly altura: number;
  readonly inicio: number;
  readonly fim: number;
  readonly titulo: string | null;
}

/**
 * Faixas "Ocupado (Google)" de UM dia, em % da altura da grade. Recorta ao dia e à grade e
 * descarta o que não toca o dia; horários inválidos são ignorados.
 */
export function faixasOcupadas(
  ocupados: readonly OcupadoGoogle[],
  dia: Date,
): readonly FaixaOcupada[] {
  const total = GRADE_FIM - GRADE_INICIO;
  const comeco = inicioDoDia(dia).getTime();
  const fimDoDia = somarDias(inicioDoDia(dia), 1).getTime();
  const faixas: FaixaOcupada[] = [];
  for (const ocupado of ocupados) {
    const de = new Date(ocupado.inicioEm).getTime();
    const ate = new Date(ocupado.fimEm).getTime();
    if (Number.isNaN(de) || Number.isNaN(ate) || ate <= de || ate <= comeco || de >= fimDoDia) {
      continue;
    }
    const inicio = Math.max(0, Math.round((de - comeco) / 60000));
    const fim = Math.min(GRADE_FIM, Math.round((Math.min(ate, fimDoDia) - comeco) / 60000));
    const a = Math.max(inicio, GRADE_INICIO);
    if (fim > a) {
      faixas.push({
        topo: ((a - GRADE_INICIO) / total) * 100,
        altura: ((fim - a) / total) * 100,
        inicio: a,
        fim,
        titulo: ocupado.titulo ?? null,
      });
    }
  }
  return faixas.sort((x, y) => x.inicio - y.inicio);
}

/** Posição da linha do "agora" em % da grade, ou `null` fora do dia ou da grade. */
export function posicaoDoAgora(agora: Date, dia: Date): number | null {
  if (!noMesmoDia(agora, dia)) {
    return null;
  }
  const minutos = minutosDoDia(agora);
  if (minutos < GRADE_INICIO || minutos > GRADE_FIM) {
    return null;
  }
  return ((minutos - GRADE_INICIO) / (GRADE_FIM - GRADE_INICIO)) * 100;
}

/** Minutos desde 00:00 a partir da posição vertical (0…1) na grade, arredondado a 30 min. */
export function minutosDaPosicao(fracao: number, passo = MINUTOS_POR_BLOCO): number {
  const limitada = Math.min(1, Math.max(0, fracao));
  const bruto = GRADE_INICIO + limitada * (GRADE_FIM - GRADE_INICIO);
  const arredondado = Math.floor(bruto / passo) * passo;
  return Math.min(GRADE_FIM - passo, Math.max(GRADE_INICIO, arredondado));
}

/** Dia + minutos → `Date` local. */
export function dataNoDia(dia: Date, minutos: number): Date {
  return new Date(dia.getFullYear(), dia.getMonth(), dia.getDate(), 0, minutos);
}

/** "2026-12-04T09:30" para o campo de data e hora. */
export function paraCampoLocal(data: Date): string {
  const dois = (n: number) => String(n).padStart(2, '0');
  return `${chaveDoDia(data)}T${dois(data.getHours())}:${dois(data.getMinutes())}`;
}

/** Horas rotuladas na régua (01:00 … 23:00; a meia-noite não leva rótulo). */
export const HORAS_DA_REGUA: readonly number[] = Array.from(
  { length: HORA_FINAL - HORA_INICIAL - 1 },
  (_, i) => HORA_INICIAL + i + 1,
);

/** Paleta de cores por pessoa (índice → classe/token). */
export const CORES_DE_PESSOA = ['ciano', 'menta', 'lima', 'coral', 'violeta', 'ambar'] as const;
