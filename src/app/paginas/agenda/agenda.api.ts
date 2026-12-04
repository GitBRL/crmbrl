import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { parametros, urlApi } from '../../nucleo/api/api';
import type { HorarioDeAtendimento } from '../configuracoes/canais/canais.modelos';
import type {
  ConflitoDeReuniao,
  StatusAtividade,
  TipoAtividade,
} from '../atividades/atividades.api';

/**
 * Contrato da agenda dos times com a API (`GET /atividades/agenda` e `GET /atividades/conflitos`;
 * REGRAS-DE-NEGOCIO.md §6, R6.x da agenda). O horário de trabalho usa o mesmo formato da janela
 * do follow-up do SDR (`{ fusoHorario, dias: { "1": [{ inicio, fim }] } }`).
 */

export type HorarioDeTrabalho = HorarioDeAtendimento;

export interface UsuarioDaAgenda {
  readonly id: string;
  readonly nome: string;
  readonly setor?: string | null;
  readonly nomeSetor?: string | null;
  readonly avatarUrl?: string | null;
  /** `null` = o padrão (segunda a sexta, 08:00–18:00). */
  readonly horarioDeTrabalho?: HorarioDeTrabalho | null;
}

export interface ItemDaAgenda {
  readonly id: string;
  readonly tipo: TipoAtividade;
  readonly titulo: string;
  readonly status: StatusAtividade;
  /** Reunião: início real; demais: o vencimento (bloco de 30 min). */
  readonly inicioEm: string;
  readonly fimEm: string;
  readonly responsavelId: string;
  readonly contato?: { readonly id: string; readonly nome: string } | null;
  readonly negocio?: { readonly id: string; readonly titulo: string } | null;
}

export interface RespostaDaAgenda {
  readonly usuarios: readonly UsuarioDaAgenda[];
  readonly itens: readonly ItemDaAgenda[];
}

export interface FiltrosDaAgenda {
  /** Início e fim do período (ISO). */
  readonly de: string;
  readonly ate: string;
  readonly usuarioIds: readonly string[];
  readonly setorId: string | null;
  readonly tipos: readonly TipoAtividade[];
}

export type { ConflitoDeReuniao };

export interface ConsultaDeConflito {
  readonly responsavelId: string;
  readonly inicioEm: string;
  readonly fimEm: string;
  /** A própria reunião, ao mudar o horário dela. */
  readonly ignorarId?: string;
}

@Injectable({ providedIn: 'root' })
export class AgendaApi {
  private readonly http = inject(HttpClient);

  agenda(filtros: FiltrosDaAgenda): Promise<RespostaDaAgenda> {
    return firstValueFrom(
      this.http.get<RespostaDaAgenda>(urlApi('atividades', 'agenda'), {
        params: parametros({
          de: filtros.de,
          ate: filtros.ate,
          usuarioIds: filtros.usuarioIds,
          setorId: filtros.setorId,
          tipos: filtros.tipos,
        }),
      }),
    );
  }

  /** Pré-checagem: reuniões pendentes do responsável que se sobrepõem ao horário. */
  async conflitos(consulta: ConsultaDeConflito): Promise<readonly ConflitoDeReuniao[]> {
    const resposta = await firstValueFrom(
      this.http.get<
        readonly ConflitoDeReuniao[] | { readonly conflitos: readonly ConflitoDeReuniao[] }
      >(urlApi('atividades', 'conflitos'), {
        params: parametros({
          responsavelId: consulta.responsavelId,
          inicioEm: consulta.inicioEm,
          fimEm: consulta.fimEm,
          ignorarId: consulta.ignorarId,
        }),
      }),
    );
    return Array.isArray(resposta)
      ? resposta
      : ((resposta as { conflitos?: readonly ConflitoDeReuniao[] }).conflitos ?? []);
  }
}
