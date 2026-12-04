import {
  agendarQuadro,
  AMOSTRAS_POR_QUADRO,
  FOLGA_INICIAL_S,
  int16ParaFloat,
  Quadrador,
  quadroDeBytes,
  reamostrarPara16k,
} from './audio-pcm';

describe('audio-pcm', () => {
  it('reamostrarPara16k: 48 kHz → 16 kHz tira a média de cada 3 amostras e guarda o resto', () => {
    const entrada = new Float32Array([0.3, 0.3, 0.3, -0.6, -0.6, -0.6, 1, 1]);
    const { saida, resto } = reamostrarPara16k(entrada, new Float32Array(0), 48_000);
    expect(Array.from(saida)).toEqual([Math.round(0.3 * 32767), Math.round(-0.6 * 32767)]);
    expect(resto.length).toBe(2);
    // O resto entra na chamada seguinte e fecha uma janela.
    const seguinte = reamostrarPara16k(new Float32Array([1]), resto, 48_000);
    expect(Array.from(seguinte.saida)).toEqual([32767]);
  });

  it('reamostrarPara16k: limita o sinal a [-1, 1] e produz 160 amostras por 10 ms a 16 kHz', () => {
    const { saida } = reamostrarPara16k(new Float32Array(160).fill(3), new Float32Array(0), 16_000);
    expect(saida.length).toBe(160);
    expect(saida[0]).toBe(32767);
  });

  it('Quadrador: entrega quadros fechados de 320 amostras e guarda o que sobra', () => {
    const quadrador = new Quadrador();
    expect(quadrador.empurrar(new Int16Array(200))).toHaveLength(0);
    const quadros = quadrador.empurrar(new Int16Array(500));
    expect(quadros).toHaveLength(2);
    expect(quadros.every((q) => q.length === AMOSTRAS_POR_QUADRO)).toBe(true);
    expect(quadrador.empurrar(new Int16Array(260))).toHaveLength(1);
  });

  it('int16ParaFloat: normaliza para [-1, 1)', () => {
    const f = int16ParaFloat(new Int16Array([0, 16384, -32768]));
    expect(Array.from(f)).toEqual([0, 0.5, -1]);
  });

  it('quadroDeBytes: ignora vazio e descarta o byte ímpar', () => {
    expect(quadroDeBytes(new ArrayBuffer(0))).toBeNull();
    expect(quadroDeBytes(new ArrayBuffer(5))?.length).toBe(2);
  });

  describe('agendarQuadro (jitter buffer)', () => {
    const duracao = 0.02;

    it('o primeiro quadro começa com folga', () => {
      const a = agendarQuadro(0, 10, duracao);
      expect(a.inicio).toBeCloseTo(10 + FOLGA_INICIAL_S);
      expect(a.reiniciou).toBe(true);
      expect(a.esvaziou).toBe(false);
    });

    it('quadros em dia ficam colados um no outro', () => {
      const a = agendarQuadro(0, 10, duracao);
      const b = agendarQuadro(a.proximo, 10.02, duracao);
      expect(b.inicio).toBeCloseTo(a.proximo);
      expect(b.reiniciou).toBe(false);
    });

    it('fila esvaziada (rede atrasou): recomeça com folga e conta o buraco', () => {
      const a = agendarQuadro(10.14, 10.5, duracao);
      expect(a.esvaziou).toBe(true);
      expect(a.inicio).toBeCloseTo(10.5 + FOLGA_INICIAL_S);
    });

    it('atraso acumulado demais: recomeça perto do agora', () => {
      const a = agendarQuadro(12, 10, duracao);
      expect(a.reiniciou).toBe(true);
      expect(a.esvaziou).toBe(false);
      expect(a.inicio).toBeCloseTo(10 + FOLGA_INICIAL_S);
    });
  });
});
