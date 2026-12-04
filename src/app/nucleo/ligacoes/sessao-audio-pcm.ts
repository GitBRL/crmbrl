import type { AvisoEmExecucao } from './aviso-gravacao';
import {
  agendarQuadro,
  AMOSTRAS_POR_QUADRO,
  int16ParaFloat,
  Quadrador,
  quadroDeBytes,
  reamostrarPara16k,
  TAXA_PCM,
} from './audio-pcm';
import type { SessaoDeMidia } from './sessao-midia';
import {
  ErroDeMidia,
  erroDeMidia,
  type EstadoDaConexao,
  MENSAGEM_DE_MIDIA,
  type QualidadeDaLigacao,
} from './sessao-webrtc';

/** Arquivo estático do AudioWorklet (não pode ser blob: a CSP só aceita scripts do próprio site). */
export const URL_DO_WORKLET = '/ligacoes/captura-pcm-v1.js';

/** O que o navegador oferece (trocável nos testes). */
export interface FabricaPcm {
  criarContexto(): AudioContext;
  criarSocket(url: string): WebSocket;
  /** Carrega o worklet e cria o nó que entrega os blocos do microfone. */
  criarCaptura(contexto: AudioContext): Promise<AudioWorkletNode>;
  midia(): MediaDevices | null;
  /** Agenda o próximo quadro do aviso (trocável nos testes). */
  esperar(ms: number): Promise<void>;
}

export const FABRICA_PCM_DO_NAVEGADOR: FabricaPcm = {
  criarContexto: () => new AudioContext(),
  criarSocket: (url) => {
    const socket = new WebSocket(url);
    socket.binaryType = 'arraybuffer';
    return socket;
  },
  criarCaptura: async (contexto) => {
    await contexto.audioWorklet.addModule(URL_DO_WORKLET);
    return new AudioWorkletNode(contexto, 'captura-pcm');
  },
  midia: () => (typeof navigator === 'undefined' ? null : (navigator.mediaDevices ?? null)),
  esperar: (ms) => new Promise((resolver) => setTimeout(resolver, ms)),
};

/** `ws(s)://host/api/v1/ligacoes/:id/audio-ao-vivo` na mesma origem da página (cookie de sessão). */
export function urlDoAudioAoVivo(
  ligacaoId: string,
  local: Pick<Location, 'protocol' | 'host'>,
): string {
  const protocolo = local.protocol === 'https:' ? 'wss' : 'ws';
  return `${protocolo}://${local.host}/api/v1/ligacoes/${encodeURIComponent(ligacaoId)}/audio-ao-vivo`;
}

export interface OpcoesSessaoPcm {
  readonly fabrica?: FabricaPcm;
  readonly microfoneId?: string | null;
}

const ESTADO_ABERTO = 1;
/** Pings para manter o WebSocket vivo atrás de proxies. */
export const INTERVALO_PING_MS = 15_000;
/** Quedas do WebSocket no meio da ligação: tenta reconectar antes de dar a ligação por perdida. */
export const MAXIMO_RECONEXOES = 5;
export const ESPERA_RECONEXAO_MS = 1_000;
/** Códigos de fechamento sem falha: ligação encerrada (1000) ou conexão substituída por outra aba (4000). */
const FECHAMENTOS_NORMAIS = [1000, 4000];

/**
 * Mídia de uma ligação pelo WhatsApp não oficial. Microfone → AudioWorklet → 16 kHz int16 →
 * WebSocket; WebSocket → fila com jitter buffer → `MediaStream` remoto (que o serviço toca num
 * `<audio>` e o gravador R30 mistura em estéreo, como no WebRTC).
 */
export class SessaoAudioPcm implements SessaoDeMidia {
  private readonly fabrica: FabricaPcm;
  private contexto: AudioContext | null = null;
  private destino: MediaStreamAudioDestinationNode | null = null;
  /** Alto-falante: a voz do cliente toca direto no contexto (o `<audio>` com o MediaStream ficava mudo). */
  private altoFalante: GainNode | null = null;
  private local: MediaStream | null = null;
  private remoto: MediaStream | null = null;
  private fonteLocal: MediaStreamAudioSourceNode | null = null;
  private captura: AudioWorkletNode | null = null;
  private socket: WebSocket | null = null;
  private url: string | null = null;
  private pulso: ReturnType<typeof setInterval> | undefined;
  private reconexoes = 0;
  private reconectando: ReturnType<typeof setTimeout> | undefined;
  private fechada = false;
  private _estado: EstadoDaConexao = 'new';
  private proximo = 0;
  private resto: Float32Array = new Float32Array(0);
  private readonly quadrador = new Quadrador();
  private avisoAtivo = false;
  private recebidos = 0;
  private esvaziadas = 0;
  private amostraAnterior: { recebidos: number; esvaziadas: number } | null = null;
  private readonly ouvintesDeEstado = new Set<(estado: EstadoDaConexao) => void>();
  private readonly ouvintesDeRemoto = new Set<(stream: MediaStream) => void>();

  constructor(private readonly opcoes: OpcoesSessaoPcm = {}) {
    this.fabrica = opcoes.fabrica ?? FABRICA_PCM_DO_NAVEGADOR;
  }

  get streamLocal(): MediaStream | null {
    return this.local;
  }

  get streamRemoto(): MediaStream | null {
    return this.remoto;
  }

  get conexao(): RTCPeerConnection | null {
    return null;
  }

  get estado(): EstadoDaConexao {
    return this.fechada ? 'closed' : this._estado;
  }

  aoMudarEstado(tratar: (estado: EstadoDaConexao) => void): () => void {
    this.ouvintesDeEstado.add(tratar);
    return () => this.ouvintesDeEstado.delete(tratar);
  }

  aoReceberAudio(tratar: (stream: MediaStream) => void): () => void {
    this.ouvintesDeRemoto.add(tratar);
    return () => this.ouvintesDeRemoto.delete(tratar);
  }

  async abrirMicrofone(
    deviceId: string | null = this.opcoes.microfoneId ?? null,
  ): Promise<MediaStream> {
    const midia = this.fabrica.midia();
    if (!midia?.getUserMedia) {
      const seguro = typeof isSecureContext === 'boolean' ? isSecureContext : true;
      const motivo = seguro ? 'nao-suportado' : 'inseguro';
      throw new ErroDeMidia(motivo, MENSAGEM_DE_MIDIA[motivo]);
    }
    try {
      // O contexto nasce aqui, ainda no gesto da pessoa (o navegador só deixa tocar depois dele).
      this.prepararContexto();
      const stream = await midia.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
        },
        video: false,
      });
      if (this.fechada) {
        stream.getTracks().forEach((faixa) => faixa.stop());
        throw new ErroDeMidia('outro', 'A ligação já terminou.');
      }
      this.local = stream;
      return stream;
    } catch (falha) {
      if (deviceId && (falha as { name?: string })?.name === 'OverconstrainedError') {
        return this.abrirMicrofone(null);
      }
      throw erroDeMidia(falha);
    }
  }

  /** No PCM não há SDP: só garante o contexto de áudio e devolve vazio. */
  async responder(): Promise<string> {
    this.prepararContexto();
    return '';
  }

  async oferecer(): Promise<string> {
    this.prepararContexto();
    return '';
  }

  async aplicarResposta(): Promise<void> {
    // sem SDP
  }

  definirMicrofoneAtivo(ativo: boolean): void {
    this.local?.getAudioTracks().forEach((faixa) => (faixa.enabled = ativo));
  }

  async trocarMicrofone(deviceId: string | null, ativo: boolean): Promise<void> {
    const midia = this.fabrica.midia();
    if (!midia || this.fechada) {
      return;
    }
    const novo = await midia.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        ...(deviceId ? { deviceId: { exact: deviceId } } : {}),
      },
      video: false,
    });
    const faixa = novo.getAudioTracks()[0];
    if (!faixa || this.fechada) {
      novo.getTracks().forEach((item) => item.stop());
      return;
    }
    faixa.enabled = ativo;
    this.local?.getAudioTracks().forEach((antiga) => {
      antiga.stop();
      this.local?.removeTrack(antiga);
    });
    this.local?.addTrack(faixa);
    if (this.fonteLocal && this.contexto && this.captura) {
      this.fonteLocal.disconnect();
      this.fonteLocal = this.contexto.createMediaStreamSource(new MediaStream([faixa]));
      this.fonteLocal.connect(this.captura);
    }
  }

  /** Abre o WebSocket de áudio e liga microfone e alto-falante. Chamar uma vez por ligação. */
  iniciarAudio(urlAudio: string): void {
    if (this.fechada || this.url) {
      return;
    }
    this.url = urlAudio;
    this.mudarEstado('connecting');
    this.conectarSocket();
    this.pulso = setInterval(() => this.enviarTexto('{"tipo":"ping"}'), INTERVALO_PING_MS);
    void this.ligarMicrofone();
  }

  /** Toca o aviso da gravação para o cliente (o microfone fica sem ir ao cliente nesse tempo). */
  tocarAviso(audio: ArrayBuffer): AvisoEmExecucao {
    let cancelado = false;
    const terminou = (async () => {
      const contexto = this.contexto;
      if (!contexto) {
        return;
      }
      try {
        const buffer = await contexto.decodeAudioData(audio.slice(0));
        const { saida } = reamostrarPara16k(
          buffer.getChannelData(0),
          new Float32Array(0),
          buffer.sampleRate,
        );
        this.avisoAtivo = true;
        for (
          let i = 0;
          i + AMOSTRAS_POR_QUADRO <= saida.length && !cancelado;
          i += AMOSTRAS_POR_QUADRO
        ) {
          this.enviarQuadro(saida.slice(i, i + AMOSTRAS_POR_QUADRO));
          await this.fabrica.esperar(20);
        }
      } finally {
        this.avisoAtivo = false;
      }
    })().catch(() => undefined);
    return { terminou, cancelar: () => (cancelado = true) };
  }

  /** Ruim quando nada chegou no intervalo ou a fila esvaziou muitas vezes. */
  async medirQualidade(): Promise<QualidadeDaLigacao> {
    if (this.fechada || this._estado !== 'connected') {
      return 'desconhecida';
    }
    const atual = { recebidos: this.recebidos, esvaziadas: this.esvaziadas };
    const anterior = this.amostraAnterior;
    this.amostraAnterior = atual;
    if (!anterior) {
      return 'desconhecida';
    }
    const novos = atual.recebidos - anterior.recebidos;
    const buracos = atual.esvaziadas - anterior.esvaziadas;
    if (novos <= 0) {
      return 'ruim';
    }
    return buracos / (novos + buracos) > 0.1 ? 'ruim' : 'boa';
  }

  /** Escolhe o alto-falante do contexto de áudio (Chrome 110+); sem suporte, fica o padrão. */
  async definirAltoFalante(deviceId: string | null): Promise<boolean> {
    const contexto = this.contexto as
      (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
    if (!contexto?.setSinkId) {
      return !deviceId;
    }
    try {
      await contexto.setSinkId(deviceId ?? '');
      return true;
    } catch {
      return false;
    }
  }

  fechar(): void {
    if (this.fechada) {
      return;
    }
    this.fechada = true;
    clearInterval(this.pulso);
    clearTimeout(this.reconectando);
    this.local?.getTracks().forEach((faixa) => faixa.stop());
    this.remoto?.getTracks().forEach((faixa) => faixa.stop());
    const socket = this.socket;
    this.socket = null;
    if (socket) {
      socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
      try {
        socket.close();
      } catch {
        // já fechado
      }
    }
    if (this.captura) {
      this.captura.port.onmessage = null;
      this.captura.disconnect();
    }
    this.fonteLocal?.disconnect();
    void this.contexto?.close?.().catch?.(() => undefined);
    this.ouvintesDeEstado.clear();
    this.ouvintesDeRemoto.clear();
  }

  // ----- Internos -----------------------------------------------------------------------------

  private conectarSocket(): void {
    if (this.fechada || !this.url) {
      return;
    }
    const socket = this.fabrica.criarSocket(this.url);
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket === socket) {
        this.reconexoes = 0;
        this.mudarEstado('connected');
      }
    };
    socket.onmessage = (evento) => {
      if (evento.data instanceof ArrayBuffer) {
        this.tocarQuadro(evento.data);
      }
    };
    socket.onerror = () => undefined;
    socket.onclose = (evento) => {
      if (this.socket !== socket || this.fechada) {
        return;
      }
      this.socket = null;
      if (FECHAMENTOS_NORMAIS.includes(evento.code)) {
        return;
      }
      if (this.reconexoes >= MAXIMO_RECONEXOES) {
        this.mudarEstado('failed');
        return;
      }
      this.reconexoes++;
      this.mudarEstado('disconnected');
      this.reconectando = setTimeout(() => this.conectarSocket(), ESPERA_RECONEXAO_MS);
    };
  }

  private enviarTexto(texto: string): void {
    if (this.socket?.readyState === ESTADO_ABERTO) {
      this.socket.send(texto);
    }
  }

  private prepararContexto(): AudioContext {
    if (!this.contexto) {
      const contexto = this.fabrica.criarContexto();
      void contexto.resume?.();
      this.contexto = contexto;
      this.destino = contexto.createMediaStreamDestination();
      this.remoto = this.destino.stream;
      this.altoFalante = contexto.createGain();
      this.altoFalante.connect(contexto.destination);
    }
    return this.contexto;
  }

  private async ligarMicrofone(): Promise<void> {
    const contexto = this.contexto;
    const local = this.local;
    if (!contexto || !local || this.fechada) {
      return;
    }
    try {
      const captura = await this.fabrica.criarCaptura(contexto);
      if (this.fechada) {
        captura.disconnect();
        return;
      }
      const mudo = contexto.createGain();
      mudo.gain.value = 0;
      this.fonteLocal = contexto.createMediaStreamSource(local);
      this.fonteLocal.connect(captura);
      // O worklet só roda se estiver ligado ao destino; o ganho zero impede o eco local.
      captura.connect(mudo);
      mudo.connect(contexto.destination);
      captura.port.onmessage = (evento: MessageEvent<Float32Array>) =>
        this.aoCapturar(evento.data, contexto.sampleRate);
      this.captura = captura;
    } catch {
      if (!this.fechada) {
        this.mudarEstado('failed');
      }
    }
  }

  private aoCapturar(bloco: Float32Array, taxa: number): void {
    const { saida, resto } = reamostrarPara16k(bloco, this.resto, taxa);
    this.resto = resto;
    for (const quadro of this.quadrador.empurrar(saida)) {
      if (!this.avisoAtivo) {
        this.enviarQuadro(quadro);
      }
    }
  }

  private enviarQuadro(quadro: Int16Array): void {
    const socket = this.socket;
    if (socket && socket.readyState === ESTADO_ABERTO) {
      socket.send(new Int16Array(quadro).buffer);
    }
  }

  private tocarQuadro(dados: ArrayBuffer): void {
    const contexto = this.contexto;
    const destino = this.destino;
    const amostras = quadroDeBytes(dados);
    if (!contexto || !destino || !amostras || amostras.length === 0) {
      return;
    }
    this.recebidos++;
    const buffer = contexto.createBuffer(1, amostras.length, TAXA_PCM);
    buffer.getChannelData(0).set(int16ParaFloat(amostras));
    const fonte = contexto.createBufferSource();
    fonte.buffer = buffer;
    fonte.connect(destino);
    if (this.altoFalante) {
      fonte.connect(this.altoFalante);
    }
    const agenda = agendarQuadro(this.proximo, contexto.currentTime, buffer.duration);
    if (agenda.esvaziou) {
      this.esvaziadas++;
    }
    this.proximo = agenda.proximo;
    fonte.start(agenda.inicio);
    if (this.recebidos === 1) {
      for (const tratar of Array.from(this.ouvintesDeRemoto)) {
        tratar(destino.stream);
      }
    }
  }

  private mudarEstado(estado: EstadoDaConexao): void {
    this._estado = estado;
    for (const tratar of Array.from(this.ouvintesDeEstado)) {
      tratar(estado);
    }
  }
}
