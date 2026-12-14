// Faixas compactadas: Opus (WebCodecs) dentro de Ogg, ~10x menor que WAV.
// Grava e lê no próprio aparelho (worker ou tela). Para o resto do app, uma faixa
// lida vira sempre o mesmo formato: PCM 16 bits intercalado a 44,1 kHz
// ({ pcm, canais, taxa, n }), venha de WAV ou de Ogg — ver lerAudio().
//
// Sincronia: o Opus trabalha a 48 kHz e tem um atraso inicial ("pre-skip", 312
// amostras) que fica no cabeçalho Ogg. O <audio> e o AudioDecoder do navegador já
// descontam esse atraso sozinhos (medido em 14/12/2026: os dois iguais, 0,7 ms do
// original); o lerAudio() só volta para 44,1 kHz com o número exato de amostras.
import { wavInt16 } from './dsp.js';
import { reamostrar, tabelaSinc, TAPS, FASES } from './transpor-core.js';

export const KBPS = 128;
const TAXA = 44100;
const TAXA_OPUS = 48000;

/** O navegador grava e toca Opus? (na tela, passe `podeTocar` de canPlayType). */
export async function opusDisponivel() {
  if (typeof AudioEncoder === 'undefined' || typeof AudioDecoder === 'undefined') return false;
  try {
    const cfg = { codec: 'opus', sampleRate: TAXA, numberOfChannels: 2, bitrate: KBPS * 1000 };
    const [e, d] = await Promise.all([AudioEncoder.isConfigSupported(cfg), AudioDecoder.isConfigSupported({ codec: 'opus', sampleRate: TAXA_OPUS, numberOfChannels: 2 })]);
    return !!(e.supported && d.supported);
  } catch { return false; }
}

// ---------- Ogg ----------

const CRC_OGG = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i << 24;
    for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function paginaOgg(pacotes, { granulo, serie, sequencia, tipo }) {
  const lacos = [];
  for (const p of pacotes) {
    let l = p.length;
    while (l >= 255) { lacos.push(255); l -= 255; }
    lacos.push(l);
  }
  const tamDados = pacotes.reduce((s, p) => s + p.length, 0);
  const pg = new Uint8Array(27 + lacos.length + tamDados);
  const v = new DataView(pg.buffer);
  pg.set([0x4f, 0x67, 0x67, 0x53]); // OggS
  pg[5] = tipo;
  v.setUint32(6, granulo % 2 ** 32, true);
  v.setUint32(10, Math.floor(granulo / 2 ** 32), true);
  v.setUint32(14, serie, true);
  v.setUint32(18, sequencia, true);
  pg[26] = lacos.length;
  pg.set(lacos, 27);
  let pos = 27 + lacos.length;
  for (const p of pacotes) { pg.set(p, pos); pos += p.length; }
  let crc = 0;
  for (let i = 0; i < pg.length; i++) crc = ((crc << 8) ^ CRC_OGG[((crc >>> 24) ^ pg[i]) & 0xff]) >>> 0;
  v.setUint32(22, crc, true);
  return pg;
}

function cabecalhoOpus(canais, preSkip) {
  const h = new Uint8Array(19);
  const v = new DataView(h.buffer);
  h.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64]); // OpusHead
  h[8] = 1; h[9] = canais;
  v.setUint16(10, preSkip, true);
  v.setUint32(12, TAXA, true);
  return h;
}

function tagsOpus() {
  const vendor = new TextEncoder().encode('Ensaio');
  const t = new Uint8Array(8 + 4 + vendor.length + 4);
  t.set(new TextEncoder().encode('OpusTags'));
  new DataView(t.buffer).setUint32(8, vendor.length, true);
  t.set(vendor, 12);
  return t;
}

/** Junta os pacotes Opus num arquivo Ogg (páginas de ~1 s). */
function montarOgg(pacotes, { canais, preSkip, amostras48 }) {
  const serie = (Math.random() * 2 ** 32) >>> 0;
  let seq = 0;
  const paginas = [
    paginaOgg([cabecalhoOpus(canais, preSkip)], { granulo: 0, serie, sequencia: seq++, tipo: 2 }),
    paginaOgg([tagsOpus()], { granulo: 0, serie, sequencia: seq++, tipo: 0 }),
  ];
  const fim = preSkip + amostras48;
  let granulo = 0;
  for (let i = 0; i < pacotes.length; i += 50) {
    const grupo = pacotes.slice(i, i + 50);
    granulo += grupo.reduce((s, p) => s + p.amostras, 0);
    const ultimo = i + 50 >= pacotes.length;
    paginas.push(paginaOgg(grupo.map((p) => p.dados), { granulo: ultimo ? fim : Math.min(granulo, fim), serie, sequencia: seq++, tipo: ultimo ? 4 : 0 }));
  }
  return new Blob(paginas, { type: 'audio/ogg; codecs=opus' });
}

/** Lê páginas Ogg: cabeçalho Opus, pacotes e o último granulo. */
function lerOgg(buf) {
  const b = new Uint8Array(buf);
  const v = new DataView(buf);
  const pacotes = [];
  let atual = [], pos = 0, granulo = 0, cabeca = null;
  while (pos + 27 <= b.length) {
    if (b[pos] !== 0x4f || b[pos + 1] !== 0x67 || b[pos + 2] !== 0x67 || b[pos + 3] !== 0x53) throw new Error('Arquivo Ogg danificado.');
    const segs = b[pos + 26];
    const g = v.getUint32(pos + 6, true) + v.getUint32(pos + 10, true) * 2 ** 32;
    let dado = pos + 27 + segs;
    for (let s = 0; s < segs; s++) {
      const l = b[pos + 27 + s];
      atual.push(b.subarray(dado, dado + l));
      dado += l;
      if (l < 255) {
        const tam = atual.reduce((x, y) => x + y.length, 0);
        const p = new Uint8Array(tam);
        let o = 0;
        for (const a of atual) { p.set(a, o); o += a.length; }
        atual = [];
        if (!cabeca) cabeca = p;
        else if (!(p[0] === 0x4f && p[1] === 0x70 && p[2] === 0x75 && p[3] === 0x73 && p[4] === 0x54)) pacotes.push(p); // pula OpusTags
      }
    }
    if (g !== 2 ** 64 - 1 && g > granulo) granulo = g;
    pos = dado;
  }
  if (!cabeca) throw new Error('Arquivo Ogg sem cabeçalho Opus.');
  const hv = new DataView(cabeca.buffer, cabeca.byteOffset, cabeca.byteLength);
  return { cabeca, canais: cabeca[9], preSkip: hv.getUint16(10, true), pacotes, granulo };
}

// ---------- Gravar ----------

/**
 * Converte 44,1 → 48 kHz aos pedaços, sem emenda e sem atraso (sinc simétrico, o mesmo
 * de reamostrar()). Assim o codificador não usa o conversor próprio do navegador,
 * que atrasava ~0,7 ms (e pode mudar de versão para versão).
 */
class ParaQuarentaOito {
  constructor(canais) {
    this.canais = canais;
    this.passo = TAXA / TAXA_OPUS;
    this.tab = tabelaSinc(0.95);
    this.cauda = Array.from({ length: canais }, () => new Float32Array(0));
    this.inicioCauda = 0; // posição (em amostras de 44,1 kHz) do 1º item da cauda
    this.feitos = 0;      // amostras de 48 kHz já entregues
  }
  /** @param planos Float32Array por canal (novas amostras a 44,1 kHz); fim = último pedaço */
  converter(planos, fim = false) {
    const juntos = planos.map((p, c) => { const j = new Float32Array(this.cauda[c].length + p.length); j.set(this.cauda[c]); j.set(p, this.cauda[c].length); return j; });
    const ate = this.inicioCauda + juntos[0].length; // fim (exclusivo) do que temos
    const meio = TAPS / 2;
    const saidas = [];
    let j = this.feitos;
    // Só gera amostras cujos vizinhos à direita já chegaram (ou é o fim: zeros).
    while (true) {
      const pos = j * this.passo;
      if (!fim && Math.floor(pos) + meio + 1 > ate) break;
      if (fim && pos >= ate) break;
      saidas.push(pos);
      j++;
    }
    const out = juntos.map(() => new Float32Array(saidas.length));
    for (let k = 0; k < saidas.length; k++) {
      const pos = saidas[k];
      const base = Math.floor(pos);
      const off = Math.round((pos - base) * FASES) * TAPS;
      const ini = base - meio + 1 - this.inicioCauda;
      for (let c = 0; c < juntos.length; c++) {
        const x = juntos[c];
        let s = 0;
        for (let t = 0; t < TAPS; t++) { const q = ini + t; if (q >= 0 && q < x.length) s += x[q] * this.tab[off + t]; }
        out[c][k] = s;
      }
    }
    this.feitos = j;
    // Guarda só o que a próxima amostra ainda vai precisar.
    const precisa = Math.max(0, Math.floor(j * this.passo) - meio + 1 - this.inicioCauda);
    this.cauda = juntos.map((x) => x.slice(Math.min(precisa, x.length)));
    this.inicioCauda += Math.min(precisa, juntos[0].length);
    return out;
  }
}

/**
 * Codifica PCM 16 bits intercalado em Opus/Ogg, aos pedaços (pouca memória).
 * @param pedacos iterável (async) de Int16Array intercaladas, na ordem
 * @param n total de amostras por canal (para cortar o fim exato)
 */
export async function codificarOpus(pedacos, n, canais = 2) {
  const pacotes = [];
  let erro = null, preSkip = 312;
  const enc = new AudioEncoder({
    output: (c, meta) => {
      const d = new Uint8Array(c.byteLength);
      c.copyTo(d);
      pacotes.push({ dados: d, amostras: Math.round((c.duration || 20000) * TAXA_OPUS / 1e6) });
      const desc = meta?.decoderConfig?.description;
      if (desc) { const h = new Uint8Array(desc.buffer || desc, desc.byteOffset || 0); if (h.length >= 12) preSkip = h[10] | (h[11] << 8); }
    },
    error: (e) => { erro = e; },
  });
  enc.configure({ codec: 'opus', sampleRate: TAXA_OPUS, numberOfChannels: canais, bitrate: KBPS * 1000 });
  const conv = new ParaQuarentaOito(canais);
  let feitos = 0;
  const enviar = (planos) => {
    const qtd = planos[0].length;
    if (!qtd) return;
    const planar = new Float32Array(qtd * canais);
    planos.forEach((p, c) => planar.set(p, c * qtd));
    enc.encode(new AudioData({ format: 'f32-planar', sampleRate: TAXA_OPUS, numberOfFrames: qtd, numberOfChannels: canais, timestamp: Math.round((feitos * 1e6) / TAXA_OPUS), data: planar }));
    feitos += qtd;
  };
  for await (const pcm of pedacos) {
    const qtd = pcm.length / canais;
    const planos = Array.from({ length: canais }, (_, c) => { const x = new Float32Array(qtd); for (let i = 0; i < qtd; i++) x[i] = pcm[i * canais + c] / 32768; return x; });
    enviar(conv.converter(planos));
    if (enc.encodeQueueSize > 8) await new Promise((r) => setTimeout(r, 0));
    if (erro) throw erro;
  }
  enviar(conv.converter(Array.from({ length: canais }, () => new Float32Array(0)), true));
  // Silêncio no fim para o codificador soltar o atraso (o corte exato vem do granulo).
  enviar(Array.from({ length: canais }, () => new Float32Array(4096)));
  await enc.flush();
  enc.close();
  if (erro) throw erro;
  return montarOgg(pacotes, { canais, preSkip, amostras48: Math.round((n * TAXA_OPUS) / TAXA) });
}

// ---------- Ler ----------

async function decodificarOgg(buf) {
  const { cabeca, canais, preSkip, pacotes, granulo } = lerOgg(buf); // granulo final = preSkip + amostras
  const amostras48 = Math.max(0, granulo - preSkip);
  const n = Math.round((amostras48 * TAXA) / TAXA_OPUS);
  // O decodificador já descarta o pre-skip: a saída começa no áudio de verdade.
  const planos = Array.from({ length: canais }, () => new Float32Array(amostras48 + 4096));
  let pos = 0, erro = null;
  const dec = new AudioDecoder({
    output: (a) => {
      const qtd = Math.min(a.numberOfFrames, planos[0].length - pos);
      for (let c = 0; c < canais; c++) {
        if (qtd > 0) a.copyTo(planos[c].subarray(pos, pos + qtd), { planeIndex: c, format: 'f32-planar', frameCount: qtd });
      }
      pos += Math.max(0, qtd);
      a.close();
    },
    error: (e) => { erro = e; },
  });
  dec.configure({ codec: 'opus', sampleRate: TAXA_OPUS, numberOfChannels: canais, description: cabeca });
  let t = 0;
  for (const p of pacotes) {
    dec.decode(new EncodedAudioChunk({ type: 'key', timestamp: t, data: p }));
    t += 20000;
    if (dec.decodeQueueSize > 32) await new Promise((r) => setTimeout(r, 0));
    if (erro) throw erro;
  }
  await dec.flush();
  dec.close();
  if (erro) throw erro;
  // Tira o atraso, volta para 44,1 kHz com o tamanho exato e grava em 16 bits.
  const pcm = new Int16Array(n * canais);
  for (let c = 0; c < canais; c++) {
    const x = reamostrar(planos[c], TAXA_OPUS / TAXA, n);
    planos[c] = null;
    for (let i = 0, j = c; i < n; i++, j += canais) { const s = x[i]; pcm[j] = (s > 1 ? 1 : s < -1 ? -1 : s) * 0x7fff; }
  }
  return { pcm, canais, taxa: TAXA, n };
}

/** Lê uma faixa (WAV ou Ogg/Opus) como PCM 16 bits intercalado a 44,1 kHz. */
export async function lerAudio(blob) {
  const buf = await blob.arrayBuffer();
  const id = String.fromCharCode(...new Uint8Array(buf, 0, 4));
  if (id === 'RIFF') return wavInt16(buf);
  if (id === 'OggS') return decodificarOgg(buf);
  throw new Error('Formato de faixa desconhecido.');
}

export const ehOgg = async (blob) => String.fromCharCode(...new Uint8Array(await blob.slice(0, 4).arrayBuffer())) === 'OggS';
