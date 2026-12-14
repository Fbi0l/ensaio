// Teste da separação em janela rolando (sem modelo de IA): a soma das 6 faixas
// devolve a música, em qualquer tamanho. Uso: node testes/teste-separacao-core.mjs
import { separar, N_AMOSTRAS } from '../js/separacao-core.js';
for (const n of [100000, N_AMOSTRAS, N_AMOSTRAS + 5, 3 * N_AMOSTRAS + 12345, 44100 * 61]) {
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { l[i] = 0.5 * Math.sin(i * 0.01); r[i] = 0.3 * Math.cos(i * 0.013); }
  // Modelo falso: faixa f = mistura * (f+1)/21 (soma das 6 = mistura)
  const falso = async (x) => { const o = new Float32Array(12 * N_AMOSTRAS); for (let f = 0; f < 6; f++) for (let c = 0; c < 2; c++) for (let i = 0; i < N_AMOSTRAS; i++) o[(f * 2 + c) * N_AMOSTRAS + i] = x[c * N_AMOSTRAS + i] * (f + 1) / 21; return o; };
  const res = await separar(falso, l, r);
  let pior = 0, onde = -1;
  for (let i = 0; i < n; i++) { let sl = 0, sr = 0; for (let f = 0; f < 6; f++) { sl += res[f][2 * i] / 32767; sr += res[f][2 * i + 1] / 32767; } const e = Math.max(Math.abs(sl - l[i]), Math.abs(sr - r[i])); if (e > pior) { pior = e; onde = i; } }
  console.log(n, 'amostras: maior erro da soma', pior.toExponential(2), "em", onde, pior < 2e-3 ? 'OK' : 'FALHA'); if (pior >= 2e-3) process.exitCode = 1;
}
