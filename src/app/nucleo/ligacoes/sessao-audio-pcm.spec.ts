import { fabricaPcmFalsa, streamFalsa } from './ligacoes-de-teste';
import {
  ESPERA_RECONEXAO_MS,
  MAXIMO_RECONEXOES,
  SessaoAudioPcm,
  urlDoAudioAoVivo,
} from './sessao-audio-pcm';

function criar() {
  const midia = () =>
    ({ getUserMedia: () => Promise.resolve(streamFalsa()) }) as unknown as MediaDevices;
  const pcm = fabricaPcmFalsa(midia);
  const sessao = new SessaoAudioPcm({ fabrica: pcm.fabrica });
  return { sessao, pcm };
}

const quadro = (n = 640): ArrayBuffer => new Int16Array(n / 2).fill(1000).buffer;

async function microtarefas(): Promise<void> {
  for (let i = 0; i < 10; i++) {
    await Promise.resolve();
  }
}

describe('SessaoAudioPcm', () => {
  afterEach(() => vi.useRealTimers());

  it('urlDoAudioAoVivo: ws em http, wss em https, na mesma origem', () => {
    expect(urlDoAudioAoVivo('a b', { protocol: 'http:', host: 'localhost:4200' })).toBe(
      'ws://localhost:4200/api/v1/ligacoes/a%20b/audio-ao-vivo',
    );
    expect(urlDoAudioAoVivo('x', { protocol: 'https:', host: 'crm.exemplo.com' })).toBe(
      'wss://crm.exemplo.com/api/v1/ligacoes/x/audio-ao-vivo',
    );
  });

  it('responder e oferecer não têm SDP e deixam o stream remoto pronto para o gravador', async () => {
    const { sessao } = criar();
    await sessao.abrirMicrofone();
    expect(await sessao.responder()).toBe('');
    expect(await sessao.oferecer()).toBe('');
    expect(sessao.streamRemoto).not.toBeNull();
    expect(sessao.conexao).toBeNull();
  });

  it('negado o microfone: ErroDeMidia com a frase para a pessoa', async () => {
    const pcm = fabricaPcmFalsa(
      () =>
        ({
          getUserMedia: () =>
            Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })),
        }) as unknown as MediaDevices,
    );
    const sessao = new SessaoAudioPcm({ fabrica: pcm.fabrica });
    await expect(sessao.abrirMicrofone()).rejects.toMatchObject({ motivo: 'negado' });
  });

  it('iniciarAudio: abre o WebSocket uma vez, fica conectada ao abrir e manda o microfone em quadros de 20 ms (16 kHz)', async () => {
    const { sessao, pcm } = criar();
    const estados: string[] = [];
    sessao.aoMudarEstado((e) => estados.push(e));
    await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    sessao.iniciarAudio('ws://x/audio');
    await microtarefas();
    expect(pcm.sockets).toHaveLength(1);
    pcm.sockets[0].abrir();
    expect(sessao.estado).toBe('connected');
    expect(estados).toEqual(['connecting', 'connected']);
    // 48 kHz: 960 amostras = 20 ms = 1 quadro de 320 amostras int16 (640 bytes).
    const captura = pcm.contextos[0].captura!;
    for (let i = 0; i < 8; i++) {
      captura.port.onmessage?.({ data: new Float32Array(128).fill(0.5) });
    }
    captura.port.onmessage?.({ data: new Float32Array(128).fill(0.5) });
    const bytes = pcm.sockets[0].enviados as ArrayBuffer[];
    expect(bytes.length).toBe(1);
    expect(bytes[0].byteLength).toBe(640);
    expect(new Int16Array(bytes[0])[0]).toBe(Math.round(0.5 * 32767));
  });

  it('não manda nada antes de o WebSocket abrir', async () => {
    const { sessao, pcm } = criar();
    await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    await microtarefas();
    pcm.contextos[0].captura!.port.onmessage?.({ data: new Float32Array(2000).fill(0.1) });
    expect(pcm.sockets[0].enviados).toHaveLength(0);
  });

  it('áudio do cliente: agenda cada quadro na fila (folga no primeiro, colados depois) e avisa o stream remoto uma vez', async () => {
    const { sessao, pcm } = criar();
    const recebidos: unknown[] = [];
    sessao.aoReceberAudio((s) => recebidos.push(s));
    await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    await microtarefas();
    const socket = pcm.sockets[0];
    socket.abrir();
    socket.receber(quadro());
    socket.receber(quadro());
    socket.receber('{"tipo":"estado"}');
    const agendados = pcm.contextos[0].agendados;
    expect(agendados).toHaveLength(2);
    expect(agendados[0].amostras).toBe(320);
    expect(agendados[0].inicio).toBeCloseTo(10.12);
    expect(agendados[1].inicio).toBeCloseTo(10.14);
    expect(recebidos).toHaveLength(1);
  });

  it('áudio do cliente: cada quadro também toca no alto-falante do contexto (não depende do <audio>)', async () => {
    const { sessao, pcm } = criar();
    await sessao.abrirMicrofone();
    const contexto = pcm.contextos[0];
    const fontes: { connect: ReturnType<typeof vi.fn> }[] = [];
    const criarFonte = contexto.createBufferSource.bind(contexto);
    contexto.createBufferSource = () => {
      const f = criarFonte();
      fontes.push(f);
      return f;
    };
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    await microtarefas();
    pcm.sockets[0].abrir();
    pcm.sockets[0].receber(quadro());
    expect(fontes).toHaveLength(1);
    const saidas = fontes[0].connect.mock.calls.map((c) => c[0]);
    expect(saidas).toHaveLength(2);
    expect(
      contexto.ganhos.some(
        (g) =>
          saidas.includes(g) && g.connect.mock.calls.some((c) => c[0] === contexto.destination),
      ),
    ).toBe(true);
  });

  it('mudo: desliga a faixa do microfone sem fechar o WebSocket', async () => {
    const { sessao } = criar();
    const microfone = await sessao.abrirMicrofone();
    sessao.definirMicrofoneAtivo(false);
    expect(microfone.getAudioTracks()[0].enabled).toBe(false);
    sessao.definirMicrofoneAtivo(true);
    expect(microfone.getAudioTracks()[0].enabled).toBe(true);
  });

  it('queda no meio da ligação: reconecta e, depois do limite, dá a conexão por falha', async () => {
    vi.useFakeTimers();
    const { sessao, pcm } = criar();
    await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    pcm.sockets[0].abrir();
    pcm.sockets[0].cair(1006);
    expect(sessao.estado).toBe('disconnected');
    vi.advanceTimersByTime(ESPERA_RECONEXAO_MS);
    expect(pcm.sockets).toHaveLength(2);
    pcm.sockets[1].abrir();
    expect(sessao.estado).toBe('connected');
    for (let i = 0; i < MAXIMO_RECONEXOES; i++) {
      pcm.sockets.at(-1)!.cair(1006);
      vi.advanceTimersByTime(ESPERA_RECONEXAO_MS);
    }
    pcm.sockets.at(-1)!.cair(1006);
    expect(sessao.estado).toBe('failed');
  });

  it('fechamento normal do servidor (1000) ou substituída por outra aba (4000) não é falha', async () => {
    const { sessao, pcm } = criar();
    await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    pcm.sockets[0].abrir();
    pcm.sockets[0].cair(1000);
    expect(sessao.estado).toBe('connected');
    expect(pcm.sockets).toHaveLength(1);
  });

  it('worklet que não carrega: a sessão falha (o serviço encerra a ligação)', async () => {
    const { sessao, pcm } = criar();
    pcm.falharWorklet = true;
    await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    await microtarefas();
    expect(sessao.estado).toBe('failed');
  });

  it('medirQualidade: boa com áudio chegando, ruim sem nada novo', async () => {
    const { sessao, pcm } = criar();
    await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    await microtarefas();
    const socket = pcm.sockets[0];
    socket.abrir();
    expect(await sessao.medirQualidade()).toBe('desconhecida');
    for (let i = 0; i < 20; i++) {
      socket.receber(quadro());
    }
    expect(await sessao.medirQualidade()).toBe('boa');
    expect(await sessao.medirQualidade()).toBe('ruim');
  });

  it('tocarAviso: manda o aviso em quadros de 20 ms e segura o microfone enquanto toca', async () => {
    const { sessao, pcm } = criar();
    await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    await microtarefas();
    const socket = pcm.sockets[0];
    socket.abrir();
    const contexto = pcm.contextos[0] as unknown as {
      decodeAudioData: (b: ArrayBuffer) => Promise<unknown>;
    };
    contexto.decodeAudioData = () =>
      Promise.resolve({
        sampleRate: 16_000,
        getChannelData: () => new Float32Array(960).fill(0.2),
      });
    const aviso = sessao.tocarAviso(new ArrayBuffer(8));
    await aviso.terminou;
    expect(socket.enviados).toHaveLength(3);
    // Terminou: o microfone volta a ir para o cliente.
    pcm.contextos[0].captura!.port.onmessage?.({ data: new Float32Array(960).fill(0.1) });
    expect(socket.enviados.length).toBeGreaterThan(3);
  });

  it('fechar: para o microfone, fecha o WebSocket e o contexto, e é idempotente', async () => {
    const { sessao, pcm } = criar();
    const microfone = await sessao.abrirMicrofone();
    await sessao.responder();
    sessao.iniciarAudio('ws://x/audio');
    await microtarefas();
    sessao.fechar();
    sessao.fechar();
    expect(microfone.getAudioTracks()[0]).toMatchObject({ parada: true });
    expect(pcm.sockets[0].fechado).toBe(true);
    expect(pcm.contextos[0].fechado).toBe(true);
    expect(sessao.estado).toBe('closed');
  });
});
