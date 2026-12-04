import type { AvisoEmExecucao } from './aviso-gravacao';
import type { AmostraDeQualidade, EstadoDaConexao, QualidadeDaLigacao } from './sessao-webrtc';

export type { AmostraDeQualidade };

/**
 * O que o `LigacaoService` pede à mídia de uma ligação. Duas implementações: `SessaoWebrtc`
 * (WhatsApp oficial, direto com a Meta) e `SessaoAudioPcm` (WhatsApp não oficial, PCM por
 * WebSocket pela API).
 */
export interface SessaoDeMidia {
  readonly streamLocal: MediaStream | null;
  readonly streamRemoto: MediaStream | null;
  /** Só no WebRTC; o aviso de gravação usa. */
  readonly conexao: RTCPeerConnection | null;
  readonly estado: EstadoDaConexao;
  aoMudarEstado(tratar: (estado: EstadoDaConexao) => void): () => void;
  aoReceberAudio(tratar: (stream: MediaStream) => void): () => void;
  abrirMicrofone(deviceId?: string | null): Promise<MediaStream>;
  responder(ofertaSdp: string): Promise<string>;
  oferecer(): Promise<string>;
  aplicarResposta(sdp: string): Promise<void>;
  definirMicrofoneAtivo(ativo: boolean): void;
  trocarMicrofone(deviceId: string | null, ativo: boolean): Promise<void>;
  medirQualidade(): Promise<QualidadeDaLigacao>;
  fechar(): void;
  /** Só no PCM: abre o WebSocket de áudio da ligação (o WebRTC já fala sozinho). */
  iniciarAudio?(urlAudio: string): void;
  /** Só no PCM: a voz do cliente toca pelo próprio contexto de áudio; escolhe o alto-falante dele. */
  definirAltoFalante?(deviceId: string | null): Promise<boolean>;
  /** Só no PCM: toca o áudio de aviso da gravação para o cliente. */
  tocarAviso?(audio: ArrayBuffer): AvisoEmExecucao;
}
