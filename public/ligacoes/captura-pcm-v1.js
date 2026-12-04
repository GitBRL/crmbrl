// AudioWorklet da ligação pelo WhatsApp não oficial: entrega ao CRM os blocos de 128 amostras do
// microfone (mono, float32). A conversão para 16 kHz int16 é feita na página (audio-pcm.ts).
class CapturaPcm extends AudioWorkletProcessor {
  process(entradas) {
    const canal = entradas[0] && entradas[0][0];
    if (canal) {
      this.port.postMessage(canal.slice(0));
    }
    return true;
  }
}
registerProcessor('captura-pcm', CapturaPcm);
