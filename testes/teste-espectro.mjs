// Confere js/espectro.js: a FFT dá o mesmo que a definição (como o modelo original fazia,
// por convolução) e a ida e volta devolve o som. Uso: node testes/teste-espectro.mjs
import { espectro, voltarAoTempo, QUADROS } from '../js/espectro.js';
import { N_AMOSTRAS as NA } from '../js/separacao-core.js';
let falhas = 0;
const conferir = (ok, msg) => { console.log(`${ok ? 'OK  ' : 'FALHA'} ${msg}`); if (!ok) falhas++; };
const x = new Float32Array(2 * NA);
let semente = 7; const ruido = () => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return semente / 0x3fffffff - 1; };
for (let i = 0; i < NA; i++) { x[i] = 0.4 * Math.sin(i * 0.0157) + 0.1 * ruido(); x[NA + i] = 0.3 * Math.sin(i * 0.071 + 1) + 0.1 * ruido(); }
const s = espectro(x);
// Definição direta em alguns pontos: borda de 1536 refletida e outra de 2048 do STFT centralizado.
const COMP = 1536 + NA + 1620, ref = (j, n) => (j < 0 ? -j : j >= n ? 2 * (n - 1) - j : j);
let pior = 0;
for (const canal of [0, 1]) for (const t of [0, 1, 100, 334, 335]) for (const k of [0, 1, 37, 900, 2047]) {
  let a = 0, b = 0;
  for (let i = 0; i < 4096; i++) {
    const v = x[canal * NA + ref(ref((t + 2) * 1024 + i - 2048, COMP) - 1536, NA)] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / 4096)) / 64;
    const g = (2 * Math.PI * ((k * i) % 4096)) / 4096; a += v * Math.cos(g); b -= v * Math.sin(g);
  }
  const p = canal * 2 * 2048 * QUADROS + k * QUADROS + t;
  pior = Math.max(pior, Math.abs(a - s[p]), Math.abs(b - s[p + 2048 * QUADROS]));
}
conferir(pior < 1e-5, `espectro igual à definição (pior diferença ${pior.toExponential(1)})`);
// Volta: 6 faixas, cada uma com um peso; soma ao que já estava na saída.
const freq = new Float32Array(6 * s.length), saida = new Float32Array(12 * NA).fill(0.01);
for (let f = 0; f < 6; f++) for (let i = 0; i < s.length; i++) freq[f * s.length + i] = s[i] * (f + 1) / 6;
voltarAoTempo(freq, saida);
// Nas pontas (1536 amostras) o próprio Demucs descarta quadros: a volta ali é parcial, igual ao original.
const PONTA = 1536;
let erro = 0;
for (let f = 0; f < 6; f++) for (let i = 0; i < 2 * NA; i++) if (i % NA >= PONTA && i % NA < NA - PONTA) erro = Math.max(erro, Math.abs(saida[f * 2 * NA + i] - 0.01 - x[i] * (f + 1) / 6));
conferir(erro < 5e-3, `ida e volta devolvem o som das 6 faixas nos 2 canais (pior diferença ${erro.toExponential(1)})`);
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
