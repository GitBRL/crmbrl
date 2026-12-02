import { formatarNumero } from '../../../nucleo/formatos';
import {
  horarioComercial,
  juntarMinutos,
  partirMinutos,
  problemasDoDia,
  type UnidadeDeTempo,
  variaveisDesconhecidas,
} from '../atendimento/apresentacao';
import type { DiaDaSemana, HorarioDeAtendimento } from '../canais/canais.modelos';
import { inteiroDoCampo, textoOuNulo } from './rotulos';
import type {
  AcaoAoTerminar,
  ConfiguracaoFollowUp,
  ModoTentativa,
  TemplateFollowUp,
  TentativaFollowUp,
  TipoHorarioFollowUp,
} from './sdr.tipos';

/** Limites do follow-up (R31.26): os mesmos da API. */
export const LIMITES_FOLLOW_UP = {
  tentativas: { min: 1, max: 5 },
  esperaMinutos: { min: 5, max: 43_200 },
  instrucao: { min: 3, max: 600 },
  texto: { min: 2, max: 1000 },
} as const;

export const ACOES_AO_TERMINAR: readonly AcaoAoTerminar[] = [
  'ENCERRAR',
  'MANTER',
  'PASSAR_EQUIPE',
  'DESQUALIFICAR',
];

/** Uma tentativa como a tela edita: a espera em número + unidade e os dois textos. */
export interface TentativaEditavel {
  readonly id: number;
  readonly espera: string | number;
  readonly unidade: UnidadeDeTempo;
  readonly modo: ModoTentativa;
  readonly instrucao: string;
  readonly texto: string;
}

/** Tudo o que a aba edita, antes de virar o corpo do PUT. */
export interface RascunhoFollowUp {
  readonly ativo: boolean;
  readonly tentativas: readonly TentativaEditavel[];
  readonly horarioTipo: TipoHorarioFollowUp;
  readonly janela: HorarioDeAtendimento;
  readonly aoTerminarEspera: string | number;
  readonly aoTerminarUnidade: UnidadeDeTempo;
  readonly aoTerminarAcao: AcaoAoTerminar;
}

export interface ErrosDaTentativa {
  readonly espera: string | null;
  readonly texto: string | null;
}

/** Padrão do §1 do contrato (desligado, três tentativas, horário comercial, resolver). */
export function followUpPadrao(): ConfiguracaoFollowUp {
  return {
    ativo: false,
    tentativas: [
      {
        esperaMinutos: 60,
        modo: 'IA',
        instrucao:
          'Retome a conversa de forma leve, lembrando o último assunto, e faça uma pergunta simples.',
      },
      {
        esperaMinutos: 1440,
        modo: 'IA',
        instrucao:
          'Pergunte se ficou alguma dúvida e ofereça ajuda com o próximo passo, sem pressionar.',
      },
      {
        esperaMinutos: 4320,
        modo: 'TEXTO',
        texto:
          'Oi, {{contato.primeiroNome}}! Vou encerrar nosso atendimento por aqui, mas é só me chamar quando quiser continuar.',
      },
    ],
    horario: { tipo: 'QUALQUER' },
    aoTerminar: { esperaMinutos: 1440, acao: 'ENCERRAR' },
  };
}

let proximoId = 1;

export function tentativaEditavel(origem: Partial<TentativaFollowUp> = {}): TentativaEditavel {
  const { valor, unidade } = partirMinutos(origem.esperaMinutos ?? 60);
  return {
    id: proximoId++,
    espera: valor,
    unidade,
    modo: origem.modo ?? 'IA',
    instrucao: origem.instrucao ?? '',
    texto: origem.texto ?? '',
  };
}

/** A configuração da API → o rascunho da tela. */
export function rascunhoDoFollowUp(
  config: ConfiguracaoFollowUp | null | undefined,
): RascunhoFollowUp {
  const c = config ?? followUpPadrao();
  const termino = partirMinutos(c.aoTerminar.esperaMinutos);
  return {
    ativo: c.ativo,
    tentativas: c.tentativas.map((t) => tentativaEditavel(t)),
    horarioTipo: c.horario.tipo,
    janela: c.horario.janela ?? horarioComercial(),
    aoTerminarEspera: termino.valor,
    aoTerminarUnidade: termino.unidade,
    aoTerminarAcao: c.aoTerminar.acao,
  };
}

/** Número + unidade → minutos; `null` quando em branco e `NaN` quando não é inteiro positivo. */
export function esperaEmMinutos(valor: string | number, unidade: UnidadeDeTempo): number | null {
  const n = inteiroDoCampo(valor);
  if (n === null) {
    return null;
  }
  return Number.isNaN(n) || n < 1 ? Number.NaN : juntarMinutos(n, unidade);
}

/** Confere a espera (5 minutos a 30 dias); `null` se serve. */
export function erroDaEspera(valor: string | number, unidade: UnidadeDeTempo): string | null {
  const minutos = esperaEmMinutos(valor, unidade);
  if (minutos === null) {
    return 'Informe a espera.';
  }
  if (Number.isNaN(minutos)) {
    return 'Use um número inteiro maior que zero.';
  }
  const { min, max } = LIMITES_FOLLOW_UP.esperaMinutos;
  return minutos < min || minutos > max
    ? `A espera vai de ${formatarNumero(min)} minutos a 30 dias.`
    : null;
}

/** Erro do texto da tentativa (instrução da IA ou texto fixo com variáveis conhecidas). */
export function erroDoTextoDaTentativa(
  tentativa: Pick<TentativaEditavel, 'modo' | 'instrucao' | 'texto'>,
  nomesDeVariaveis: readonly string[] | null,
): string | null {
  if (tentativa.modo === 'IA') {
    const { min, max } = LIMITES_FOLLOW_UP.instrucao;
    const n = textoOuNulo(tentativa.instrucao).length;
    return n < min || n > max ? `A instrução precisa ter de ${min} a ${max} caracteres.` : null;
  }
  const { min, max } = LIMITES_FOLLOW_UP.texto;
  const texto = textoOuNulo(tentativa.texto);
  if (texto.length < min || texto.length > max) {
    return `O texto precisa ter de ${min} a ${formatarNumero(max)} caracteres.`;
  }
  if (nomesDeVariaveis !== null) {
    const desconhecidas = variaveisDesconhecidas(
      tentativa.texto,
      nomesDeVariaveis.map((nome) => ({ nome })),
    );
    if (desconhecidas.length > 0) {
      return `Variável desconhecida: ${desconhecidas.map((n) => `{{${n}}}`).join(', ')}.`;
    }
  }
  return null;
}

export function errosDaTentativa(
  tentativa: TentativaEditavel,
  nomesDeVariaveis: readonly string[] | null,
): ErrosDaTentativa {
  return {
    espera: erroDaEspera(tentativa.espera, tentativa.unidade),
    texto: erroDoTextoDaTentativa(tentativa, nomesDeVariaveis),
  };
}

/** Horário próprio: ao menos um dia aberto e sem intervalo inválido (mesma regra do horário do canal). */
export function erroDoHorarioProprio(janela: HorarioDeAtendimento): string | null {
  const dias = Object.entries(janela.dias) as [
    DiaDaSemana,
    HorarioDeAtendimento['dias'][DiaDaSemana],
  ][];
  const abertos = dias.filter(([, intervalos]) => (intervalos ?? []).length > 0);
  if (abertos.length === 0) {
    return 'Abra pelo menos um dia para enviar o follow-up.';
  }
  for (const [, intervalos] of abertos) {
    const problema = problemasDoDia(intervalos ?? []);
    if (problema) {
      return problema;
    }
  }
  return null;
}

/** Todos os erros do rascunho; `[]` = pode salvar. */
export function errosDoRascunho(
  r: RascunhoFollowUp,
  nomesDeVariaveis: readonly string[] | null,
): readonly string[] {
  const erros: string[] = [];
  const { min, max } = LIMITES_FOLLOW_UP.tentativas;
  if (r.tentativas.length < min || r.tentativas.length > max) {
    erros.push(`Use de ${min} a ${max} tentativas.`);
  }
  r.tentativas.forEach((t, i) => {
    const e = errosDaTentativa(t, nomesDeVariaveis);
    if (e.espera) {
      erros.push(`Tentativa ${i + 1}: ${e.espera}`);
    }
    if (e.texto) {
      erros.push(`Tentativa ${i + 1}: ${e.texto}`);
    }
  });
  const termino = erroDaEspera(r.aoTerminarEspera, r.aoTerminarUnidade);
  if (termino) {
    erros.push(`Ao terminar: ${termino}`);
  }
  if (r.horarioTipo === 'PROPRIO') {
    const horario = erroDoHorarioProprio(r.janela);
    if (horario) {
      erros.push(horario);
    }
  }
  return erros;
}

/** O rascunho → o `followUp` do PUT `/sdr/configuracao` (só os campos do modo de cada tentativa). */
export function montarFollowUp(r: RascunhoFollowUp): ConfiguracaoFollowUp {
  return {
    ativo: r.ativo,
    tentativas: r.tentativas.map((t) => ({
      esperaMinutos: esperaEmMinutos(t.espera, t.unidade) ?? 0,
      modo: t.modo,
      ...(t.modo === 'IA' ? { instrucao: t.instrucao.trim() } : { texto: t.texto.trim() }),
    })),
    horario:
      r.horarioTipo === 'PROPRIO' ? { tipo: 'PROPRIO', janela: r.janela } : { tipo: r.horarioTipo },
    aoTerminar: {
      esperaMinutos: esperaEmMinutos(r.aoTerminarEspera, r.aoTerminarUnidade) ?? 0,
      acao: r.aoTerminarAcao,
    },
  };
}

/** O que mudou em relação ao salvo (liga o botão Salvar e o Descartar). */
export function mudouFollowUp(r: RascunhoFollowUp, salvo: ConfiguracaoFollowUp): boolean {
  return JSON.stringify(montarFollowUp(r)) !== JSON.stringify(normalizarSalvo(salvo));
}

function normalizarSalvo(c: ConfiguracaoFollowUp): ConfiguracaoFollowUp {
  return montarFollowUp(rascunhoDoFollowUp(c));
}

/** Template escolhido de um canal oficial → o `templateFollowUp` do PUT do canal. */
export function montarTemplateFollowUp(
  nome: string,
  idioma: string,
  variaveisDoCorpo: readonly string[],
): TemplateFollowUp {
  const corpo = variaveisDoCorpo.map((v) => v.trim());
  return { nome, idioma, ...(corpo.length > 0 ? { variaveis: { corpo } } : {}) };
}

/** "Seg a Sex": quais canais precisam do aviso. Só o oficial manda template fora da janela. */
export function ehCanalOficial(tipo: string): boolean {
  return tipo === 'WHATSAPP_OFICIAL';
}

/** Descrição curta da espera para quem usa leitor de tela ("2 horas depois da mensagem anterior"). */
export function quandoDaTentativa(indice: number): string {
  return indice === 0
    ? 'depois da última mensagem da IA sem resposta do lead'
    : 'depois da mensagem anterior sem resposta';
}
