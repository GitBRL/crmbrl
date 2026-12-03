import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { type Pagina, parametros, urlApi } from '../../nucleo/api/api';
import type { TemplatesDaConversa } from '../atendimento/atendimento.tipos';
import type {
  AcaoProspeccao,
  CanalDeProspeccao,
  ConsultaProspeccoes,
  DadosProspeccao,
  DadosProspeccaoContato,
  DetalheProspeccao,
  ItemProspeccao,
  PedidoPrevia,
  PreviaProspeccao,
  RespostaProspeccaoContato,
  ResumoProspeccao,
} from './prospeccao.tipos';

/** Chamadas da prospecção pela IA (`/sdr/prospeccoes…`, R31.27). Falhas chegam como `ErroApi`. */
@Injectable({ providedIn: 'root' })
export class ProspeccaoApi {
  private readonly http = inject(HttpClient);

  canais(): Promise<readonly CanalDeProspeccao[]> {
    return firstValueFrom(
      this.http.get<readonly CanalDeProspeccao[]>(urlApi('sdr', 'canais-de-prospeccao')),
    );
  }

  /** Templates aprovados do canal; rota própria, porque o líder de Marketing não usa o Atendimento. */
  templatesDoCanal(canalId: string): Promise<Pick<TemplatesDaConversa, 'suportado' | 'itens'>> {
    return firstValueFrom(
      this.http.get<Pick<TemplatesDaConversa, 'suportado' | 'itens'>>(
        urlApi('sdr', 'canais-de-prospeccao', canalId, 'templates'),
      ),
    );
  }

  previa(pedido: PedidoPrevia): Promise<PreviaProspeccao> {
    return firstValueFrom(
      this.http.post<PreviaProspeccao>(urlApi('sdr', 'prospeccoes', 'previa'), pedido),
    );
  }

  criar(dados: DadosProspeccao): Promise<ResumoProspeccao> {
    return firstValueFrom(this.http.post<ResumoProspeccao>(urlApi('sdr', 'prospeccoes'), dados));
  }

  /** A individual: aceita a resposta como `{ item, previstoPara }` ou como o item com `previstoPara`. */
  async prospectarContato(dados: DadosProspeccaoContato): Promise<RespostaProspeccaoContato> {
    const resposta = await firstValueFrom(
      this.http.post<
        RespostaProspeccaoContato | (ItemProspeccao & { readonly previstoPara?: string | null })
      >(urlApi('sdr', 'prospeccoes', 'contato'), dados),
    );
    if ('item' in resposta) {
      return resposta.previstoPara === undefined ? { ...resposta, previstoPara: null } : resposta;
    }
    const { previstoPara, ...item } = resposta;
    const extras = resposta as { enviada?: boolean; aviso?: string | null };
    return {
      item: item as ItemProspeccao,
      previstoPara: previstoPara ?? null,
      enviada: extras.enviada,
      aviso: extras.aviso,
    };
  }

  listar(consulta: ConsultaProspeccoes): Promise<Pagina<ResumoProspeccao>> {
    return firstValueFrom(
      this.http.get<Pagina<ResumoProspeccao>>(urlApi('sdr', 'prospeccoes'), {
        params: parametros({
          pagina: consulta.pagina,
          porPagina: consulta.porPagina,
          status: consulta.status.join(',') || null,
        }),
      }),
    );
  }

  detalhar(id: string, pagina: number, porPagina: number): Promise<DetalheProspeccao> {
    return firstValueFrom(
      this.http.get<DetalheProspeccao>(urlApi('sdr', 'prospeccoes', id), {
        params: parametros({ pagina, porPagina }),
      }),
    );
  }

  agir(id: string, acao: AcaoProspeccao): Promise<ResumoProspeccao> {
    return firstValueFrom(
      this.http.post<ResumoProspeccao>(urlApi('sdr', 'prospeccoes', id, acao), {}),
    );
  }
}
