import type { HorarioDeAtendimento } from '../configuracoes/canais/canais.modelos';
import type { SegmentoApi } from '../disparos/disparos.tipos';
import type { TemperaturaSdr, SituacaoSdr } from '../../nucleo/sdr/sdr.tipos';
import type { VarianteSelo } from '../../ui/selo/selo';

/**
 * Formatos da prospecção pela IA (R31.27, contrato G6 §1). Os nomes de rota e de enum são os do
 * contrato; os campos que ele não fixa seguem o padrão dos Disparos e do SDR (ver o relatório).
 */

export type TipoCanalProspeccao = 'WHATSAPP' | 'WHATSAPP_OFICIAL';

export type StatusProspeccao = 'AGENDADA' | 'EM_ANDAMENTO' | 'PAUSADA' | 'CONCLUIDA' | 'CANCELADA';
export const STATUS_PROSPECCAO: readonly StatusProspeccao[] = [
  'AGENDADA',
  'EM_ANDAMENTO',
  'PAUSADA',
  'CONCLUIDA',
  'CANCELADA',
];

export const ROTULO_STATUS_PROSPECCAO: Readonly<Record<StatusProspeccao, string>> = {
  AGENDADA: 'Agendada',
  EM_ANDAMENTO: 'Em andamento',
  PAUSADA: 'Pausada',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
};

export const VARIANTE_STATUS_PROSPECCAO: Readonly<Record<StatusProspeccao, VarianteSelo>> = {
  AGENDADA: 'ciano',
  EM_ANDAMENTO: 'menta',
  PAUSADA: 'lima',
  CONCLUIDA: 'contorno',
  CANCELADA: 'coral',
};

export type StatusItemProspeccao = 'PENDENTE' | 'ENVIADO' | 'IGNORADO' | 'FALHOU' | 'CANCELADO';

export const ROTULO_STATUS_ITEM: Readonly<Record<StatusItemProspeccao, string>> = {
  PENDENTE: 'Na fila',
  ENVIADO: 'Enviado',
  IGNORADO: 'Ignorado',
  FALHOU: 'Falhou',
  CANCELADO: 'Cancelado',
};

export const VARIANTE_STATUS_ITEM: Readonly<Record<StatusItemProspeccao, VarianteSelo>> = {
  PENDENTE: 'neutro',
  ENVIADO: 'menta',
  IGNORADO: 'lima',
  FALHOU: 'coral',
  CANCELADO: 'contorno',
};

/** Códigos de motivo de um contato não poder ser prospectado (R31.27). */
export type MotivoProspeccao =
  | 'sem_telefone'
  | 'excluido'
  | 'opt_out'
  | 'nao_contatar_whatsapp'
  | 'negocio_aberto'
  | 'cliente'
  | 'com_responsavel'
  | 'conversa_com_pessoa'
  | 'ia_ja_atende'
  | 'prospectado_recentemente';

export const ROTULO_MOTIVO: Readonly<Record<MotivoProspeccao, string>> = {
  sem_telefone: 'Sem telefone',
  excluido: 'Contato excluído',
  opt_out: 'Pediu para não receber mensagens',
  nao_contatar_whatsapp: 'Marcado como "não contatar por WhatsApp"',
  negocio_aberto: 'Tem negócio aberto',
  cliente: 'Já é cliente',
  com_responsavel: 'Já tem uma pessoa como responsável',
  conversa_com_pessoa: 'Tem conversa aberta com uma pessoa',
  ia_ja_atende: 'A IA já atende este contato',
  prospectado_recentemente: 'Prospectado há pouco tempo',
};

/** O motivo em português; um código novo da API aparece como veio. */
export function rotuloDoMotivo(
  motivo: string | null | undefined,
  rotuloDaApi?: string | null,
): string {
  if (rotuloDaApi) {
    return rotuloDaApi;
  }
  if (!motivo) {
    return '';
  }
  return ROTULO_MOTIVO[motivo as MotivoProspeccao] ?? motivo;
}

export const MIN_OBJETIVO = 10;
export const MAX_OBJETIVO = 600;
export const MAX_CONTATOS = 2000;
export const SUGESTOES_OBJETIVO: readonly string[] = [
  'Convidar para o próximo evento da empresa',
  'Retomar o contato e oferecer o diagnóstico gratuito',
  'Apresentar a empresa e descobrir o que o contato procura',
];

/** `GET /sdr/canais-de-prospeccao`. */
export interface CanalDeProspeccao {
  readonly id: string;
  readonly nome: string;
  readonly tipo: TipoCanalProspeccao;
  /** Quantas prospecções ainda cabem hoje no limite diário do canal. */
  readonly restanteHoje: number;
  readonly limiteDiario: number;
}

export interface TemplateProspeccao {
  readonly nome: string;
  readonly idioma: string;
  readonly variaveis?: { readonly corpo: readonly string[] };
}

export interface HorarioEnvioApi extends HorarioDeAtendimento {}

export const LIMITE_POR_DIA_PADRAO = 40;
export const INTERVALO_MINIMO_PADRAO = 120;
export const INTERVALO_MAXIMO_PADRAO = 300;
export const INTERVALO_MINIMO_PERMITIDO = 30;

export interface LimitesProspeccaoPedido {
  readonly limitePorDia: number;
  readonly intervaloMinimoSegundos: number;
  readonly intervaloMaximoSegundos: number;
  readonly horarioEnvio: HorarioDeAtendimento;
}

/** Quem entra: lista de contatos (até 2000) ou segmento (o mesmo dos Disparos). */
export interface PublicoProspeccao {
  readonly contatoIds?: readonly string[];
  readonly segmento?: SegmentoApi;
}

/** `POST /sdr/prospeccoes/previa`. */
export interface PedidoPrevia extends PublicoProspeccao, Partial<LimitesProspeccaoPedido> {
  readonly canalId: string;
}

export interface ContatoDaPrevia {
  readonly id: string;
  readonly nome: string;
  /** Mascarado pela API (LGPD). */
  readonly telefone: string | null;
  /** Só na amostra da prévia: motivo de o contato ser ignorado (código e texto da API). */
  readonly motivo?: string | null;
  readonly rotulo?: string | null;
}

export interface IgnoradoPorMotivo {
  readonly motivo: MotivoProspeccao | string;
  /** Texto pronto da API; sem ele, vale o rótulo do front. */
  readonly rotulo?: string;
  readonly total: number;
}

export interface PreviaProspeccao {
  readonly total: number;
  readonly elegiveis: number;
  readonly ignorados: readonly IgnoradoPorMotivo[];
  readonly amostra: readonly ContatoDaPrevia[];
  /** Quanto tempo o envio leva pelos limites e pelo horário. */
  readonly estimativaMinutos: number | null;
}

/** `POST /sdr/prospeccoes`. */
export interface DadosProspeccao extends PublicoProspeccao, LimitesProspeccaoPedido {
  readonly nome: string;
  readonly canalId: string;
  readonly objetivo: string;
  /** `IA` (WhatsApp comum: a IA escreve) ou `TEMPLATE` (oficial). */
  readonly modoAbertura: 'IA' | 'TEMPLATE';
  readonly template?: TemplateProspeccao;
  /** ISO; sem ele, começa na hora. */
  readonly inicioEm?: string;
}

/** `POST /sdr/prospeccoes/contato`. */
export interface DadosProspeccaoContato {
  readonly contatoId: string;
  readonly canalId: string;
  readonly objetivo: string;
  readonly template?: TemplateProspeccao;
}

export interface ItemProspeccao {
  readonly id: string;
  readonly contato: ContatoDaPrevia;
  readonly status: StatusItemProspeccao;
  readonly motivo: MotivoProspeccao | string | null;
  /** Texto do motivo pronto da API. */
  readonly rotuloMotivo?: string | null;
  readonly enviadoEm: string | null;
  readonly respondeu: boolean;
  readonly situacaoSdr: SituacaoSdr | null;
  readonly nota: number | null;
  readonly temperatura: TemperaturaSdr | null;
  readonly conversaId: string | null;
}

/** Resposta da individual: o item e quando ele deve sair (`null` se já saiu ou não sairá). */
export interface RespostaProspeccaoContato {
  readonly item: ItemProspeccao;
  readonly previstoPara: string | null;
  readonly enviada?: boolean;
  /** Texto pronto da API ("A IA vai enviar às 09:04 de 03/12 (fora do horário de envio)."). */
  readonly aviso?: string | null;
}

/** O que a API deixa fazer com a prospecção agora. */
export interface AcoesProspeccao {
  readonly pausar: boolean;
  readonly retomar: boolean;
  readonly cancelar: boolean;
}

export interface ContagemProspeccao {
  readonly total: number;
  readonly enviados: number;
  readonly pendentes?: number;
  readonly ignorados?: number;
  readonly falharam?: number;
  readonly responderam: number;
  readonly qualificados: number;
}

export interface ResumoProspeccao extends ContagemProspeccao {
  readonly id: string;
  readonly nome: string;
  readonly canal: {
    readonly id: string;
    readonly nome: string;
    readonly tipo: TipoCanalProspeccao;
  };
  readonly status: StatusProspeccao;
  readonly criadaPor: { readonly id: string; readonly nome: string } | null;
  readonly criadoEm: string;
  readonly acoes?: AcoesProspeccao;
  /** Por que está pausada (a API pausa sozinha em alguns casos). */
  readonly pausaMotivo?: string | null;
  readonly proximoEnvioEm?: string | null;
}

export interface DetalheProspeccao extends ResumoProspeccao {
  readonly objetivo: string;
  readonly modoAbertura: 'IA' | 'TEMPLATE';
  readonly limitePorDia: number;
  readonly intervaloMinimoSegundos: number;
  readonly intervaloMaximoSegundos: number;
  readonly horarioEnvio: HorarioDeAtendimento | null;
  readonly inicioEm: string | null;
  readonly itens: {
    readonly itens: readonly ItemProspeccao[];
    readonly total: number;
    readonly pagina: number;
    readonly porPagina: number;
  };
}

export interface ConsultaProspeccoes {
  readonly pagina: number;
  readonly porPagina: number;
  readonly status: readonly StatusProspeccao[];
}

export type AcaoProspeccao = 'pausar' | 'retomar' | 'cancelar';

/** Porcentagem de itens já resolvidos (enviados, ignorados, falhos) sobre o total. */
export function progressoDaProspeccao(c: ContagemProspeccao): number {
  if (c.total <= 0) {
    return 0;
  }
  const resolvidos = c.pendentes === undefined ? c.enviados : Math.max(0, c.total - c.pendentes);
  return Math.min(100, Math.round((resolvidos / c.total) * 100));
}

export function podePausar(status: StatusProspeccao): boolean {
  return status === 'EM_ANDAMENTO' || status === 'AGENDADA';
}
export function podeRetomar(status: StatusProspeccao): boolean {
  return status === 'PAUSADA';
}
export function podeCancelar(status: StatusProspeccao): boolean {
  return status === 'EM_ANDAMENTO' || status === 'AGENDADA' || status === 'PAUSADA';
}

/** "cerca de 2 h 30 min": a estimativa de duração do envio em lote. */
export function descreverDuracao(minutos: number | null | undefined): string {
  if (minutos === null || minutos === undefined) {
    return '';
  }
  if (minutos < 1) {
    return 'menos de 1 minuto';
  }
  if (minutos < 60) {
    return `cerca de ${Math.round(minutos)} min`;
  }
  const horas = Math.floor(minutos / 60);
  if (horas >= 24) {
    const dias = Math.round(minutos / 60 / 24);
    return `cerca de ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  }
  const resto = Math.round(minutos % 60);
  return resto ? `cerca de ${horas} h ${resto} min` : `cerca de ${horas} h`;
}

/** Horário de envio de partida: segunda a sexta, das 9h às 18h, em São Paulo. */
export function horarioDeEnvioPadrao(): HorarioDeAtendimento {
  // Qualquer horário: todos os dias, 24 horas (decisão de 07/12/2026). Dá para restringir no editor.
  const diaInteiro = () => [{ inicio: '00:00', fim: '24:00' }];
  return {
    fusoHorario: 'America/Sao_Paulo',
    dias: Object.fromEntries(['0', '1', '2', '3', '4', '5', '6'].map((d) => [d, diaInteiro()])),
  };
}

/** Quantos dias distintos o horário abre (zero = nunca envia). */
export function horarioTemDia(horario: HorarioDeAtendimento): boolean {
  return Object.values(horario.dias).some((intervalos) => (intervalos?.length ?? 0) > 0);
}

/** Ações liberadas: as da API quando vêm; senão deduzidas pela situação. */
export function acoesDaProspeccao(p: {
  readonly status: StatusProspeccao;
  readonly acoes?: AcoesProspeccao;
}): AcoesProspeccao {
  return (
    p.acoes ?? {
      pausar: podePausar(p.status),
      retomar: podeRetomar(p.status),
      cancelar: podeCancelar(p.status),
    }
  );
}
