/**
 * Tipos da agenda do Google e do Meet (G11): a conexão de cada pessoa e o que uma reunião guarda
 * do evento criado no Google. A API sincroniza por fila; a tela só mostra o estado.
 */

/** A agenda está pronta ou o Google pediu para entrar de novo (`invalid_grant`). */
export type EstadoDaConexaoGoogle = 'CONECTADA' | 'RECONECTAR';

/** `GET /agenda-google/conexao`: a conexão da própria pessoa. */
export interface ConexaoAgendaGoogle {
  /** O Admin cadastrou o app do Google em Configurações > Apps de login? */
  readonly appConfigurado: boolean;
  readonly conectada: boolean;
  readonly estado: EstadoDaConexaoGoogle | null;
  /** E-mail da conta do Google conectada. */
  readonly email: string | null;
  readonly conectadaEm: string | null;
  readonly ultimoErro: string | null;
  readonly ultimoErroEm?: string | null;
}

export type EstadoDaSincronizacao = 'PENDENTE' | 'OK' | 'ERRO';

/** `sincronizacao` da atividade: `null` quando a reunião não vai ao Google. */
export interface SincronizacaoGoogle {
  readonly estado: EstadoDaSincronizacao;
  readonly erro: string | null;
  readonly em: string | null;
}

/** Uma pessoa com a agenda conectada, como o Admin a vê (`GET /agenda-google/conexoes`). */
export interface ConexaoDeUsuarioGoogle {
  readonly usuario: {
    readonly id: string;
    readonly nome: string;
    readonly avatarUrl?: string | null;
  };
  readonly email: string | null;
  readonly estado: EstadoDaConexaoGoogle;
  readonly conectadaEm: string | null;
  readonly ultimoErro: string | null;
  readonly ultimoErroEm?: string | null;
}

/** O que a atividade (reunião) devolve sobre o evento do Google. */
export interface DadosGoogleDaAtividade {
  readonly gerarMeet?: boolean;
  readonly convidarContato?: boolean;
  readonly meetLink?: string | null;
  readonly googleEventoLink?: string | null;
  readonly sincronizacao?: SincronizacaoGoogle | null;
}

/** Só endereços https do Google Meet viram link (nada vindo da API é aceito às cegas). */
export function linkDoMeetValido(link: string | null | undefined): string | null {
  if (!link) {
    return null;
  }
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && url.hostname === 'meet.google.com' ? url.href : null;
  } catch {
    return null;
  }
}

/** Só https do Google Agenda (`calendar.google.com`, `www.google.com/calendar`). */
export function linkDoEventoValido(link: string | null | undefined): string | null {
  if (!link) {
    return null;
  }
  try {
    const url = new URL(link);
    return url.protocol === 'https:' && /(^|\.)google\.com$/.test(url.hostname) ? url.href : null;
  } catch {
    return null;
  }
}

export const ROTULO_DA_SINCRONIZACAO: Readonly<Record<EstadoDaSincronizacao, string>> = {
  PENDENTE: 'Enviando para a agenda do Google…',
  OK: 'Na agenda do Google',
  ERRO: 'Não foi para a agenda do Google',
};

/** A reunião tem algo do Google para mostrar? */
export function temDadosDoGoogle(dados: DadosGoogleDaAtividade | null | undefined): boolean {
  return !!dados && (!!dados.meetLink || !!dados.sincronizacao);
}
