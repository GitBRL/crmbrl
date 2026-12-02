import type { CanalDoAtendimento } from '../../paginas/atendimento/atendimento.tipos';

/** **Só para specs.** Um canal de WhatsApp ativo e disponível, no formato de `GET /atendimento/canais`. */
export function canalDeWhatsapp(ajustes: Partial<CanalDoAtendimento> = {}): CanalDoAtendimento {
  return {
    id: 'canal-1',
    tipo: 'WHATSAPP',
    nome: 'WhatsApp Vendas',
    ativo: true,
    disponivel: true,
    filaPadrao: null,
    situacaoHorario: { aberto: true, proximaAbertura: null, proximoFechamento: null },
    pesquisaSatisfacao: false,
    ...ajustes,
  };
}
