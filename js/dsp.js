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

/** Mono com metade da taxa, direto do PCM 16 bits (sem converter os canais inteiros). */
export function monoReduzido(fonte) {
  const { pcm, canais, taxa, n: total } = fonte.pcm ? fonte : wavInt16(fonte);
  const n = Math.floor(total / 2);
  const m = new Float32Array(n);
  const k = 1 / (32768 * 2 * canais);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = 2 * i * canais, fim = j + 2 * canais; j < fim; j++) s += pcm[j];
    m[i] = s * k;
  }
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

/** WAV 16 bits a partir de canais Float32, numa única alocação (sem cópia extra). */
export function wavBytes(canais, taxa) {
  const n = canais[0].length, c = canais.length;
  const out = new Uint8Array(44 + n * c * 2);
  out.set(wavCabecalho(n, c, taxa));
  const pcm = new Int16Array(out.buffer, 44, n * c);
  for (let k = 0; k < c; k++) {
    const x = canais[k];
    for (let i = 0, j = k; i < n; i++, j += c) {
      const s = x[i];
      pcm[j] = (s > 1 ? 1 : s < -1 ? -1 : s) * 0x7fff;
    }
  }
  return out;
}

/** Visão Int16 (sem copiar) dos dados de um WAV 16 bits: { pcm, canais, taxa, n }. */
export function wavInt16(buf) {
  const v = new DataView(buf);
  let pos = 12, canais = 2, taxa = 44100, ini = 44, tam = buf.byteLength - 44;
  while (pos + 8 <= buf.byteLength) {
    const id = String.fromCharCode(v.getUint8(pos), v.getUint8(pos + 1), v.getUint8(pos + 2), v.getUint8(pos + 3));
    const t = v.getUint32(pos + 4, true);
    if (id === 'fmt ') { canais = v.getUint16(pos + 10, true); taxa = v.getUint32(pos + 12, true); }
    if (id === 'data') { ini = pos + 8; tam = Math.min(t, buf.byteLength - ini); break; }
    pos += 8 + t + (t & 1);
  }
  const n = Math.floor(tam / (2 * canais));
  const pcm = ini % 2 === 0 ? new Int16Array(buf, ini, n * canais) : new Int16Array(buf.slice(ini, ini + n * canais * 2));
  return { pcm, canais, taxa, n };
}

/** Um canal de um PCM 16 bits intercalado, em Float32. */
export function canalFloat({ pcm, canais, n }, c) {
  const x = new Float32Array(n);
  for (let i = 0, j = c; i < n; i++, j += canais) x[i] = pcm[j] / 32768;
  return x;
}

/** Nível (RMS aproximado) e forma de onda resumida de um PCM 16 bits estéreo intercalado. */
export function resumoInt16(pcm, canais = 2, colunas = 600) {
  const n = Math.floor(pcm.length / canais);
  let s = 0, k = 0;
  for (let i = 0; i < n; i += 64) { for (let c = 0; c < canais; c++) { const v = pcm[i * canais + c] / 32768; s += v * v; } k += canais; }
  const picos = new Float32Array(colunas);
  const tam = Math.max(1, Math.floor(n / colunas));
  for (let col = 0; col < colunas; col++) {
    let m = 0;
    for (let i = col * tam; i < (col + 1) * tam && i < n; i += 8) { const v = Math.abs(pcm[i * canais]); if (v > m) m = v; }
    picos[col] = m / 32768;
  }
  return { nivel: Math.sqrt(s / Math.max(1, k)), picos };
}

/**
 * Nível e forma de onda montados aos poucos (um trecho de cada vez), para não
 * precisar da faixa inteira na memória. Mesmo resultado de resumoInt16.
 */
export function criarResumo(n, faixas = 6, canais = 2) {
  const BALDE = 1024;
  const env = Array.from({ length: faixas }, () => new Float32Array(Math.ceil(n / BALDE)));
  const soma = new Float64Array(faixas), conta = new Float64Array(faixas);
  return {
    adicionar(f, inicio, pcm) {
      const qtd = pcm.length / canais;
      const e = env[f];
      for (let i = 0; i < qtd; i++) {
        const pos = inicio + i;
        const v = Math.abs(pcm[i * canais]) / 32768;
        const k = Math.floor(pos / BALDE);
        if (v > e[k]) e[k] = v;
        if (pos % 64 === 0) { for (let c = 0; c < canais; c++) { const x = pcm[i * canais + c] / 32768; soma[f] += x * x; } conta[f] += canais; }
      }
    },
    resultado(f, colunas = 600) {
      const e = env[f];
      const picos = new Float32Array(colunas);
      for (let col = 0; col < colunas; col++) {
        let m = 0;
        for (let k = Math.floor((col * e.length) / colunas); k < Math.max(Math.floor((col * e.length) / colunas) + 1, Math.floor(((col + 1) * e.length) / colunas)); k++) if (e[k] > m) m = e[k];
        picos[col] = m;
      }
      return { nivel: Math.sqrt(soma[f] / Math.max(1, conta[f])), picos };
    },
  };
}
