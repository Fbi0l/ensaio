// Espectro (STFT) e volta (ISTFT) da separação, feitos aqui com FFT.
// No modelo original essas contas eram convoluções gigantes (134 MB de tabelas e ~25%
// do tempo de cada trecho). O modelo em /modelo/ recebe o espectro pronto e devolve
// o ramo da frequência, que voltarAoTempo() soma ao ramo do tempo.
import { fft } from './dsp.js';
import { N_AMOSTRAS } from './separacao-core.js';

const N = 4096, SALTO = 1024, BINS = 2048;
export const QUADROS = 336;
export const FORMA_ESPECTRO = [1, 2, 2, BINS, QUADROS];
const BORDA = 1536;                             // reflexo que o Demucs põe antes do trecho
const COMP = BORDA + N_AMOSTRAS + 1620;         // trecho + bordas (múltiplo do salto)
const CENTRO = N / 2;                           // reflexo do STFT centralizado
const ESCALA = 1 / 64;                          // 1 / raiz(N)
const PLANO = BINS * QUADROS;

let prep = null;
function preparar() {
  if (prep) return prep;
  const w = new Float64Array(N);
  for (let i = 0; i < N; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  // Soma das janelas ao quadrado (o modelo conta 340 quadros, com 2 vazios em cada ponta).
  const peso = new Float64Array(COMP + N);
  for (let q = 0; q < QUADROS + 4; q++) for (let i = 0; i < N; i++) peso[q * SALTO + i] += w[i] * w[i];
  const ganho = new Float64Array(N_AMOSTRAS);
  for (let i = 0; i < N_AMOSTRAS; i++) ganho[i] = ESCALA / peso[CENTRO + BORDA + i];
  // De onde vem cada amostra do sinal com bordas (os dois reflexos, um dentro do outro).
  const origem = new Int32Array(COMP + N);
  const refletir = (j, n) => (j < 0 ? -j : j >= n ? 2 * (n - 1) - j : j);
  for (let i = 0; i < origem.length; i++) origem[i] = refletir(refletir(i - CENTRO, COMP) - BORDA, N_AMOSTRAS);
  prep = { w, ganho, origem, re: new Float64Array(N), im: new Float64Array(N) };
  return prep;
}

/** Espectro dos 2 canais: [canal, real/imaginário, frequência, quadro]. Uma FFT faz os dois canais. */
export function espectro(x) {
  const { w, origem, re, im } = preparar();
  const s = new Float32Array(4 * PLANO);
  for (let t = 0; t < QUADROS; t++) {
    const ini = (t + 2) * SALTO;
    for (let i = 0; i < N; i++) {
      const j = origem[ini + i];
      re[i] = x[j] * w[i];
      im[i] = x[N_AMOSTRAS + j] * w[i];
    }
    fft(re, im);
    for (let k = 0; k < BINS; k++) {
      const m = (N - k) % N, p = k * QUADROS + t;
      s[p] = (re[k] + re[m]) * ESCALA / 2;
      s[PLANO + p] = (im[k] - im[m]) * ESCALA / 2;
      s[2 * PLANO + p] = (im[k] + im[m]) * ESCALA / 2;
      s[3 * PLANO + p] = (re[m] - re[k]) * ESCALA / 2;
    }
  }
  return s;
}

/** Soma ao ramo do tempo ([6,2,N], alterado no lugar) o som do ramo da frequência. */
export function voltarAoTempo(freq, saida) {
  const { w, ganho, re, im } = preparar();
  const a = new Float64Array(COMP + N), b = new Float64Array(COMP + N);
  const faixas = freq.length / (4 * PLANO), ini0 = CENTRO + BORDA;
  for (let f = 0; f < faixas; f++) {
    a.fill(0); b.fill(0);
    const o = f * 4 * PLANO;
    for (let t = 0; t < QUADROS; t++) {
      // Esquerdo + i·direito numa FFT só; a inversa sai trocando real e imaginário.
      for (let k = 0; k < BINS; k++) {
        const p = o + k * QUADROS + t;
        const er = freq[p], ei = k ? freq[p + PLANO] : 0, dr = freq[p + 2 * PLANO], di = k ? freq[p + 3 * PLANO] : 0;
        im[k] = er - di; re[k] = ei + dr;
        if (k) { im[N - k] = er + di; re[N - k] = dr - ei; }
      }
      re[BINS] = im[BINS] = 0;
      fft(re, im);
      const ini = (t + 2) * SALTO;
      for (let i = 0; i < N; i++) { a[ini + i] += im[i] * w[i]; b[ini + i] += re[i] * w[i]; }
    }
    const e = 2 * f * N_AMOSTRAS, d = e + N_AMOSTRAS;
    for (let i = 0; i < N_AMOSTRAS; i++) {
      saida[e + i] += a[ini0 + i] * ganho[i];
      saida[d + i] += b[ini0 + i] * ganho[i];
    }
  }
  return saida;
}
