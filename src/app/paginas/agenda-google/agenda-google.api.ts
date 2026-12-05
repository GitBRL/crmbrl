import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { urlApi } from '../../nucleo/api/api';
import type { LoginIniciado } from '../integracoes/login/login.tipos';
import type { ConexaoAgendaGoogle, ConexaoDeUsuarioGoogle } from './agenda-google.tipos';

/** Agenda do Google da própria pessoa (`/agenda-google/conexao`) e a nova tentativa de uma reunião. */
@Injectable({ providedIn: 'root' })
export class AgendaGoogleApi {
  private readonly http = inject(HttpClient);

  conexao(): Promise<ConexaoAgendaGoogle> {
    return firstValueFrom(this.http.get<ConexaoAgendaGoogle>(urlApi('agenda-google', 'conexao')));
  }

  /**
   * Começa o login. A API só devolve `urlDialogo`, `expiraEm` e `enderecoDeRetorno` (não há id
   * de conexão): `conexaoId` vai vazio e a janela aceita o retorno do Google sem conexão.
   */
  async iniciar(): Promise<LoginIniciado> {
    const resposta = await firstValueFrom(
      this.http.post<Omit<LoginIniciado, 'conexaoId'>>(
        urlApi('agenda-google', 'conexao', 'iniciar'),
        {},
      ),
    );
    return { conexaoId: '', ...resposta };
  }

  /** Quem tem a agenda conectada e funcionando (para as opções de Meet de outro responsável). */
  async usuariosConectados(): Promise<readonly string[]> {
    const resposta = await firstValueFrom(
      this.http.get<{ readonly usuarioIds: readonly string[] }>(
        urlApi('agenda-google', 'usuarios-conectados'),
      ),
    );
    return resposta.usuarioIds;
  }

  /** Só o Admin: quem conectou a agenda (lista em Apps de login). */
  conexoes(): Promise<readonly ConexaoDeUsuarioGoogle[]> {
    return firstValueFrom(
      this.http.get<readonly ConexaoDeUsuarioGoogle[]>(urlApi('agenda-google', 'conexoes')),
    );
  }

  desconectar(): Promise<void> {
    return firstValueFrom(this.http.delete<void>(urlApi('agenda-google', 'conexao')));
  }

  /** Tenta de novo mandar a reunião para o Google (`POST /atividades/:id/google/sincronizar`). */
  sincronizar(atividadeId: string): Promise<unknown> {
    return firstValueFrom(
      this.http.post<unknown>(urlApi('atividades', atividadeId, 'google', 'sincronizar'), {}),
    );
  }
}
