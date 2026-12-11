// Ferramentas de sinal compartilhadas (navegador, workers e testes em Node):
// FFT, janela de Hann, leitura/escrita de WAV e mono reduzido.

const cacheFFT = new Map();

function tabelas(n) {
  let t = cacheFFT.get(n);
  if (t) return t;
  const bits = Math.log2(n);
  const rev = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    let r = 0;
    for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b);
    rev[i] = r;
  }
  const cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos((2 * Math.PI * i) / n); sin[i] = -Math.sin((2 * Math.PI * i) / n); }
  t = { rev, cos, sin };
  cacheFFT.set(n, t);
  return t;
}

/** FFT complexa no lugar (tamanho potência de 2). */
export function fft(re, im) {
  const n = re.length;
  const { rev, cos, sin } = tabelas(n);
  for (let i = 0; i < n; i++) {
    const j = rev[i];
    if (j > i) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let tam = 2; tam <= n; tam <<= 1) {
    const meio = tam >> 1, passo = n / tam;
    for (let i = 0; i < n; i += tam) {
      for (let j = 0, k = 0; j < meio; j++, k += passo) {
        const a = i + j, b = a + meio;
        const tr = re[b] * cos[k] - im[b] * sin[k];
        const ti = re[b] * sin[k] + im[b] * cos[k];
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
      }
    }
  }
}

export function hann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/**
 * Espectro de magnitude quadro a quadro.
 * @param {(quadro:number, mag:Float32Array)=>void} aoQuadro
 */
export function stft(x, tam, salto, aoQuadro) {
  const w = hann(tam);
  const re = new Float32Array(tam), im = new Float32Array(tam);
  const mag = new Float32Array(tam / 2 + 1);
  const quadros = Math.max(0, Math.floor((x.length - tam) / salto) + 1);
  for (let q = 0; q < quadros; q++) {
    const ini = q * salto;
    for (let i = 0; i < tam; i++) { re[i] = x[ini + i] * w[i]; im[i] = 0; }
    fft(re, im);
    for (let k = 0; k <= tam / 2; k++) mag[k] = Math.hypot(re[k], im[k]);
    aoQuadro(q, mag);
  }
  return quadros;
}

// ---------- WAV ----------

/** Lê WAV PCM 16 bits (o formato que o app gera). */
export function lerWav(buf) {
  const v = new DataView(buf);
  let pos = 12, canais = 2, taxa = 44100, bits = 16, ini = 44, tam = buf.byteLength - 44;
  while (pos + 8 <= buf.byteLength) {
    const id = String.fromCharCode(v.getUint8(pos), v.getUint8(pos + 1), v.getUint8(pos + 2), v.getUint8(pos + 3));
    const t = v.getUint32(pos + 4, true);
    if (id === 'fmt ') { canais = v.getUint16(pos + 10, true); taxa = v.getUint32(pos + 12, true); bits = v.getUint16(pos + 22, true); }
    if (id === 'data') { ini = pos + 8; tam = Math.min(t, buf.byteLength - ini); break; }
    pos += 8 + t + (t & 1);
  }
  if (bits !== 16) throw new Error('WAV precisa ser 16 bits.');
  const n = Math.floor(tam / (2 * canais));
  const pcm = new Int16Array(buf, ini, n * canais);
  const saida = Array.from({ length: canais }, () => new Float32Array(n));
  for (let i = 0; i < n; i++) for (let c = 0; c < canais; c++) saida[c][i] = pcm[i * canais + c] / 32768;
  return { canais: saida, taxa };
}

/** Mono com metade da taxa, direto do WAV 16 bits (gasta 4x menos memória). */
export function monoReduzido(buf) {
  const { canais, taxa } = lerWav(buf);
  const [l, r = l] = canais;
  const n = Math.floor(l.length / 2);
  const m = new Float32Array(n);
  for (let i = 0; i < n; i++) m[i] = (l[2 * i] + r[2 * i] + l[2 * i + 1] + r[2 * i + 1]) * 0.25;
  return { mono: m, taxa: taxa / 2 };
}

/** WAV 16 bits com 1 ou 2 canais. `partes` permite montar sem copiar tudo de uma vez. */
export function wavCabecalho(amostras, canais, taxa) {
  const dados = amostras * canais * 2;
  const b = new ArrayBuffer(44);
  const v = new DataView(b);
  const txt = (p, s) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
  txt(0, 'RIFF'); v.setUint32(4, 36 + dados, true); txt(8, 'WAVE');
  txt(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, canais, true);
  v.setUint32(24, taxa, true); v.setUint32(28, taxa * canais * 2, true); v.setUint16(32, canais * 2, true); v.setUint16(34, 16, true);
  txt(36, 'data'); v.setUint32(40, dados, true);
  return new Uint8Array(b);
}

export function pcm16(canais) {
  const n = canais[0].length, c = canais.length;
  const out = new Int16Array(n * c);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < c; k++) {
      const s = canais[k][i];
      out[i * c + k] = (s > 1 ? 1 : s < -1 ? -1 : s) * 0x7fff;
    }
  }
  return new Uint8Array(out.buffer);
}

export function wavBytes(canais, taxa) {
  const cab = wavCabecalho(canais[0].length, canais.length, taxa);
  const dados = pcm16(canais);
  const out = new Uint8Array(cab.length + dados.length);
  out.set(cab); out.set(dados, cab.length);
  return out;
}
