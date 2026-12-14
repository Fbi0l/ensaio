// Teste do transpor: a altura muda o esperado e a música não sai do lugar.
// Uso: node testes/teste-transpor.mjs
import { transpor } from '../js/transpor-core.js';

const taxa = 44100;
let falhas = 0;
const conferir = (ok, msg) => { console.log(`${ok ? 'OK  ' : 'FALHA'} ${msg}`); if (!ok) falhas++; };

// Frequência dominante por cruzamentos de zero (sinal senoidal puro).
function freqMedia(x, a, b) {
  let cruz = 0, primeiro = -1, ultimo = -1;
  for (let i = a + 1; i < b; i++) if (x[i - 1] < 0 && x[i] >= 0) { cruz++; if (primeiro < 0) primeiro = i; ultimo = i; }
  return ((cruz - 1) * taxa) / (ultimo - primeiro);
}

// Seno de 440 Hz + "estalos" a cada 0,5 s para medir a sincronia.
const dur = 8, n = dur * taxa;
const l = new Float32Array(n), r = new Float32Array(n);
for (let i = 0; i < n; i++) l[i] = r[i] = 0.4 * Math.sin((2 * Math.PI * 440 * i) / taxa);
const ruido = new Float32Array(n);
for (let t = 0.25; t < dur - 0.5; t += 0.5) {
  const i0 = Math.round(t * taxa);
  for (let i = 0; i < 400; i++) ruido[i0 + i] = Math.exp(-i / 60) * (i % 2 ? 0.9 : -0.9);
}

for (const st of [2, -3, 5, -5]) {
  const t0 = performance.now();
  const [sl, sr] = transpor([l, r], st);
  const ms = performance.now() - t0;
  conferir(sl.length === n && sr.length === n, `${st > 0 ? '+' : ''}${st}: mesmo tamanho (${sl.length}); ${(ms / dur).toFixed(0)} ms por segundo de áudio estéreo`);
  const esperado = 440 * 2 ** (st / 12);
  const f = freqMedia(sl, taxa, 6 * taxa);
  conferir(Math.abs(f / esperado - 1) < 0.01, `   altura ${f.toFixed(1)} Hz (esperado ${esperado.toFixed(1)})`);
  // Sincronia: os estalos continuam no mesmo lugar (±10 ms)
  const [cl] = transpor([ruido], st);
  let pior = 0;
  for (let t = 0.75; t < dur - 1; t += 0.5) {
    const i0 = Math.round(t * taxa);
    let mi = i0, mv = 0;
    for (let i = i0 - 2000; i < i0 + 2000; i++) { const e = Math.abs(cl[i]); if (e > mv) { mv = e; mi = i; } }
    pior = Math.max(pior, Math.abs(mi - i0) / taxa);
  }
  conferir(pior < 0.016, `   estalos no lugar (desvio máximo ${(pior * 1000).toFixed(1)} ms)`);
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
if (falhas) process.exitCode = 1;

// O caminho usado no app (WAV → WAV, um canal por vez) dá o mesmo resultado.
{
  const { transporWav } = await import('../js/transpor-core.js');
  const dsp = await import('../js/dsp.js');
  const wav = dsp.wavBytes([l, r], taxa);
  const saida = dsp.wavInt16(transporWav(wav.buffer, 3, dsp).buffer);
  const [ref] = transpor([l, r], 3);
  let pior = 0;
  for (let i = 0; i < n; i++) pior = Math.max(pior, Math.abs(saida.pcm[2 * i] / 32768 - ref[i]));
  const ok = saida.n === n && pior < 1e-3;
  console.log(`${ok ? 'OK  ' : 'FALHA'} WAV → WAV igual ao cálculo direto (diferença máxima ${pior.toExponential(1)})`);
  if (!ok) process.exitCode = 1;
}
