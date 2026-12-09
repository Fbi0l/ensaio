// Utilidades de áudio: decodificar qualquer arquivo para 44,1 kHz estéreo
// e gerar WAV 16 bits (formato leve e que qualquer programa abre).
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

export function gerarWav(esquerdo, direito, taxa = TAXA) {
  const n = esquerdo.length;
  const dados = n * 4;
  const buf = new ArrayBuffer(44 + dados);
  const v = new DataView(buf);
  const txt = (pos, s) => { for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + dados, true); txt(8, 'WAVE');
  txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, taxa, true); v.setUint32(28, taxa * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, dados, true);
  const pcm = new Int16Array(buf, 44);
  for (let i = 0; i < n; i++) {
    pcm[2 * i] = Math.max(-1, Math.min(1, esquerdo[i])) * 0x7fff;
    pcm[2 * i + 1] = Math.max(-1, Math.min(1, direito[i])) * 0x7fff;
  }
  return new Blob([buf], { type: 'audio/wav' });
}

// Nível médio (RMS) da faixa: serve para esconder faixas praticamente vazias.
export function energia(canal) {
  let s = 0;
  const passo = 64;
  for (let i = 0; i < canal.length; i += passo) s += canal[i] * canal[i];
  return Math.sqrt(s / Math.max(1, canal.length / passo));
}

// Forma de onda resumida para desenhar no estúdio.
export function picos(canal, colunas = 600) {
  const tam = Math.max(1, Math.floor(canal.length / colunas));
  const out = new Float32Array(colunas);
  for (let c = 0; c < colunas; c++) {
    let m = 0;
    const ini = c * tam;
    for (let i = ini; i < ini + tam && i < canal.length; i += 8) m = Math.max(m, Math.abs(canal[i]));
    out[c] = m;
  }
  return out;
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
