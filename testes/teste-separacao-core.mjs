// Teste da separação em janela rolando (sem modelo de IA): a soma das 6 faixas
// devolve a música, em qualquer tamanho. Uso: node testes/teste-separacao-core.mjs
import { separar, N_AMOSTRAS, contarBlocos } from '../js/separacao-core.js';

/** Roda a separação juntando os trechos (como o worker faz), opcionalmente parando e continuando. */
async function separarJuntando(modelo, l, r, pararEm = null) {
  const res = Array.from({ length: 6 }, () => new Int16Array(2 * l.length));
  const guardar = (b, inicio, partes) => partes.forEach((p, f) => res[f].set(p, 2 * inicio));
  if (pararEm == null) { await separar(modelo, l, r, { aoFechar: guardar }); return res; }
  // 1ª tentativa: "a aba dorme" depois de `pararEm` blocos
  let feitos = 0;
  try {
    await separar(modelo, l, r, { aoFechar: (b, i, p) => { if (b >= pararEm) throw new Error('dormiu'); guardar(b, i, p); feitos = b + 1; } });
  } catch (e) { if (e.message !== 'dormiu') throw e; }
  // 2ª: continua do zero de memória, só com o que estava guardado
  await separar(modelo, l, r, { aoFechar: guardar, deBloco: feitos });
  return res;
}
for (const n of [100000, N_AMOSTRAS, N_AMOSTRAS + 5, 3 * N_AMOSTRAS + 12345, 44100 * 61]) {
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { l[i] = 0.5 * Math.sin(i * 0.01); r[i] = 0.3 * Math.cos(i * 0.013); }
  // Modelo falso: faixa f = mistura * (f+1)/21 (soma das 6 = mistura)
  const falso = async (x) => { const o = new Float32Array(12 * N_AMOSTRAS); for (let f = 0; f < 6; f++) for (let c = 0; c < 2; c++) for (let i = 0; i < N_AMOSTRAS; i++) o[(f * 2 + c) * N_AMOSTRAS + i] = x[c * N_AMOSTRAS + i] * (f + 1) / 21; return o; };
  const res = await separarJuntando(falso, l, r);
  let pior = 0, onde = -1;
  for (let i = 0; i < n; i++) { let sl = 0, sr = 0; for (let f = 0; f < 6; f++) { sl += res[f][2 * i] / 32767; sr += res[f][2 * i + 1] / 32767; } const e = Math.max(Math.abs(sl - l[i]), Math.abs(sr - r[i])); if (e > pior) { pior = e; onde = i; } }
  console.log(n, 'amostras: maior erro da soma', pior.toExponential(2), "em", onde, pior < 2e-3 ? 'OK' : 'FALHA'); if (pior >= 2e-3) process.exitCode = 1;
}

// Continuar de onde parou dá exatamente o mesmo resultado de separar de uma vez.
{
  const n = 44100 * 40;
  const l = new Float32Array(n), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { l[i] = 0.5 * Math.sin(i * 0.003) * Math.sin(i * 0.00007); r[i] = 0.4 * Math.cos(i * 0.0041); }
  // Modelo falso com "memória" do bloco (não linear), para pegar erro na sobreposição
  const falso = async (x) => { const o = new Float32Array(12 * N_AMOSTRAS); for (let f = 0; f < 6; f++) for (let c = 0; c < 2; c++) for (let i = 0; i < N_AMOSTRAS; i++) { const v = x[c * N_AMOSTRAS + i]; o[(f * 2 + c) * N_AMOSTRAS + i] = Math.tanh(v * (f + 1)) / 6; } return o; };
  const inteiro = await separarJuntando(falso, l, r);
  const blocos = contarBlocos(n);
  for (const parada of [1, 3, blocos - 1]) {
    const retomado = await separarJuntando(falso, l, r, parada);
    let iguais = true;
    for (let f = 0; f < 6 && iguais; f++) for (let i = 0; i < inteiro[f].length; i++) if (inteiro[f][i] !== retomado[f][i]) { iguais = false; break; }
    console.log(`parou depois de ${parada} de ${blocos} blocos e continuou: ${iguais ? 'idêntico OK' : 'DIFERENTE — FALHA'}`);
    if (!iguais) process.exitCode = 1;
  }
}
