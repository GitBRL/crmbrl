/**
 * Funções puras do áudio PCM das ligações pelo WhatsApp não oficial: o navegador troca com o CRM
 * quadros de 20 ms de PCM 16 bits mono a 16 kHz (320 amostras = 640 bytes), nos dois sentidos.
 */

export const TAXA_PCM = 16_000;
export const AMOSTRAS_POR_QUADRO = 320;
export const BYTES_POR_QUADRO = AMOSTRAS_POR_QUADRO * 2;

/** Folga inicial da fila de reprodução (jitter buffer), em segundos. */
export const FOLGA_INICIAL_S = 0.12;
/** Se a fila ficar mais perto que isto do "agora", ela esvaziou: recomeça com folga. */
export const FOLGA_MINIMA_S = 0.03;
/** Se a fila passar disto à frente do "agora", o atraso acumulou: recomeça com folga. */
export const FOLGA_MAXIMA_S = 0.6;

/**
 * Converte o áudio do microfone (float, na taxa do `AudioContext`) para int16 a 16 kHz, tirando a
 * média de cada janela (suficiente para voz). `resto` leva as amostras que ainda não fecharam uma
 * janela para a próxima chamada.
 */
export function reamostrarPara16k(
  entrada: Float32Array,
  resto: Float32Array,
  taxaOrigem: number,
): { readonly saida: Int16Array; readonly resto: Float32Array } {
  const razao = taxaOrigem / TAXA_PCM;
  const todo = new Float32Array(resto.length + entrada.length);
  todo.set(resto);
  todo.set(entrada, resto.length);
  const n = Math.floor(todo.length / razao);
  const saida = new Int16Array(n);
  for (let k = 0; k < n; k++) {
    const a = Math.floor(k * razao);
    const b = Math.max(a + 1, Math.floor((k + 1) * razao));
    let soma = 0;
    for (let j = a; j < b; j++) {
      soma += todo[j] ?? 0;
    }
    const v = Math.max(-1, Math.min(1, soma / (b - a)));
    saida[k] = Math.round(v * 32767);
  }
  return { saida, resto: todo.slice(Math.min(todo.length, Math.floor(n * razao))) };
}

export function int16ParaFloat(entrada: Int16Array): Float32Array {
  const saida = new Float32Array(entrada.length);
  for (let i = 0; i < entrada.length; i++) {
    saida[i] = (entrada[i] ?? 0) / 32768;
  }
  return saida;
}

/** Acumula amostras e as devolve em quadros fechados de 320 amostras. */
export class Quadrador {
  private pendente = new Int16Array(0);

  empurrar(amostras: Int16Array): Int16Array[] {
    const todo = new Int16Array(this.pendente.length + amostras.length);
    todo.set(this.pendente);
    todo.set(amostras, this.pendente.length);
    const quadros: Int16Array[] = [];
    let inicio = 0;
    while (todo.length - inicio >= AMOSTRAS_POR_QUADRO) {
      quadros.push(todo.slice(inicio, inicio + AMOSTRAS_POR_QUADRO));
      inicio += AMOSTRAS_POR_QUADRO;
    }
    this.pendente = todo.slice(inicio);
    return quadros;
  }
}

export interface AgendaDoQuadro {
  /** Instante (relógio do `AudioContext`) em que o quadro começa a tocar. */
  readonly inicio: number;
  /** Onde a fila termina depois deste quadro. */
  readonly proximo: number;
  /** A fila esvaziou ou acumulou atraso e foi reiniciada com folga. */
  readonly reiniciou: boolean;
  /** A fila tinha esvaziado (falta de áudio, "buraco"). */
  readonly esvaziou: boolean;
}

/**
 * Jitter buffer simples: cada quadro que chega é agendado logo depois do anterior. Se a fila
 * esvaziou (rede atrasou) ou o atraso acumulou, recomeça `FOLGA_INICIAL_S` à frente do agora.
 */
export function agendarQuadro(proximo: number, agora: number, duracao: number): AgendaDoQuadro {
  const esvaziou = proximo !== 0 && proximo < agora + FOLGA_MINIMA_S;
  const reiniciou = proximo === 0 || esvaziou || proximo > agora + FOLGA_MAXIMA_S;
  const inicio = reiniciou ? agora + FOLGA_INICIAL_S : proximo;
  return { inicio, proximo: inicio + duracao, reiniciou, esvaziou: esvaziou && proximo !== 0 };
}

/** Une os quadros recebidos do servidor (binário) em `Int16Array`; ignora tamanhos ímpares. */
export function quadroDeBytes(dados: ArrayBuffer): Int16Array | null {
  if (dados.byteLength < 2) {
    return null;
  }
  return new Int16Array(dados.slice(0, dados.byteLength - (dados.byteLength % 2)));
}
