// Utilidades de áudio: decodificar qualquer arquivo para 44,1 kHz estéreo e formatar tempo/tamanho.
// WAV, nível e forma de onda ficam em dsp.js.
import { TAXA } from './separacao-core.js';

export async function decodificarArquivo(arquivo) {
  const bytes = await arquivo.arrayBuffer();
  const Ctx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  // OfflineAudioContext a 44,1 kHz já reamostra na decodificação.
  const ctx = new Ctx(2, TAXA, TAXA);
  let buf;
  try {
    buf = await ctx.decodeAudioData(bytes);
  } catch {
    throw new Error('Não consegui ler esse arquivo. Use MP3, WAV, M4A, OGG ou FLAC.');
  }
  if (buf.sampleRate !== TAXA) buf = await reamostrar(buf);
  const esquerdo = new Float32Array(buf.getChannelData(0));
  const direito = new Float32Array(buf.numberOfChannels > 1 ? buf.getChannelData(1) : buf.getChannelData(0));
  return { esquerdo, direito, duracao: buf.duration };
}

async function reamostrar(buf) {
  const ctx = new OfflineAudioContext(2, Math.ceil(buf.duration * TAXA), TAXA);
  const fonte = ctx.createBufferSource();
  fonte.buffer = buf;
  fonte.connect(ctx.destination);
  fonte.start();
  return ctx.startRendering();
}

export function formatarTempo(seg) {
  if (!isFinite(seg)) seg = 0;
  const m = Math.floor(seg / 60);
  const s = Math.floor(seg % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatarBytes(b) {
  if (b > 1e9) return `${(b / 1e9).toFixed(1)} GB`;
  if (b > 1e6) return `${(b / 1e6).toFixed(0)} MB`;
  return `${Math.max(1, Math.round(b / 1e3))} KB`;
}
