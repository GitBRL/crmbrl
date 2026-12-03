import type {
  CanalDeProspeccao,
  DetalheProspeccao,
  ItemProspeccao,
  PreviaProspeccao,
  ResumoProspeccao,
} from './prospeccao.tipos';

export function canalDeProspeccao(ajustes: Partial<CanalDeProspeccao> = {}): CanalDeProspeccao {
  return {
    id: 'canal-1',
    nome: 'WhatsApp Vendas',
    tipo: 'WHATSAPP',
    restanteHoje: 42,
    limiteDiario: 60,
    ...ajustes,
  };
}

export function previaDeTeste(ajustes: Partial<PreviaProspeccao> = {}): PreviaProspeccao {
  return {
    total: 10,
    elegiveis: 7,
    ignorados: [
      { motivo: 'opt_out', total: 2 },
      { motivo: 'negocio_aberto', total: 1 },
    ],
    amostra: [
      { id: 'ct-1', nome: 'Maria Souza', telefone: '+55 (11) *****-0001' },
      { id: 'ct-2', nome: 'João Lima', telefone: '+55 (11) *****-0002' },
    ],
    estimativaMinutos: 150,
    ...ajustes,
  };
}

export function itemDeProspeccao(ajustes: Partial<ItemProspeccao> = {}): ItemProspeccao {
  return {
    id: 'it-1',
    contato: { id: 'ct-1', nome: 'Maria Souza', telefone: '+55 (11) *****-0001' },
    status: 'ENVIADO',
    motivo: null,
    enviadoEm: '2026-12-02T13:30:00.000Z',
    respondeu: true,
    situacaoSdr: 'ATIVA',
    nota: 62,
    temperatura: 'MORNO',
    conversaId: 'conv-1',
    ...ajustes,
  };
}

export function resumoDeProspeccao(ajustes: Partial<ResumoProspeccao> = {}): ResumoProspeccao {
  return {
    id: 'pr-1',
    nome: 'Convite Salus',
    canal: { id: 'canal-1', nome: 'WhatsApp Vendas', tipo: 'WHATSAPP' },
    status: 'EM_ANDAMENTO',
    criadaPor: { id: 'u-1', nome: 'Ana Ribeiro' },
    criadoEm: '2026-12-02T12:00:00.000Z',
    total: 10,
    enviados: 4,
    pendentes: 5,
    ignorados: 1,
    falharam: 0,
    responderam: 2,
    qualificados: 1,
    ...ajustes,
  };
}

export function detalheDeProspeccao(
  ajustes: Partial<DetalheProspeccao> = {},
  itens: readonly ItemProspeccao[] = [
    itemDeProspeccao(),
    itemDeProspeccao({
      id: 'it-2',
      contato: { id: 'ct-2', nome: 'João Lima', telefone: '+55 (11) *****-0002' },
      status: 'IGNORADO',
      motivo: 'opt_out',
      enviadoEm: null,
      respondeu: false,
      situacaoSdr: null,
      nota: null,
      temperatura: null,
      conversaId: null,
    }),
  ],
): DetalheProspeccao {
  return {
    ...resumoDeProspeccao(),
    objetivo: 'Convidar para o Salus de 18/12',
    modoAbertura: 'IA',
    limitePorDia: 40,
    intervaloMinimoSegundos: 120,
    intervaloMaximoSegundos: 300,
    horarioEnvio: null,
    inicioEm: null,
    itens: { itens, total: itens.length, pagina: 1, porPagina: 20 },
    ...ajustes,
  };
}
