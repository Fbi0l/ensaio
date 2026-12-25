// Compara o modelo enxugado (modelo/ + js/espectro.js) com o original: áudio, velocidade e memória.
// Uso: npm i onnxruntime-web; node testes/modelo/comparar.mjs original.onnx
import fs from 'node:fs';
import * as ort from 'onnxruntime-web';
import { N_AMOSTRAS as N } from '../../js/separacao-core.js';
import { espectro, voltarAoTempo, FORMA_ESPECTRO } from '../../js/espectro.js';
ort.env.wasm.numThreads = 2;
const x = new Float32Array(2 * N);
let s = 7; const r = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x3fffffff - 1; };
for (let i = 0; i < N; i++) { const t = i / 44100, b = Math.exp(-((t * 2) % 1) * 12); x[i] = 0.25 * Math.sin(691 * t) + 0.15 * Math.sin(2765 * t) + 0.2 * r() * b; x[N + i] = 0.25 * Math.sin(691 * t) + 0.1 * Math.sin(4147 * t) + 0.2 * r() * b; }
const rodar = async (arq, novo) => {
  const op = { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled', enableCpuMemArena: false, enableMemPattern: false, ...(novo && { executionMode: 'parallel' }) };
  let t = performance.now(); const ses = await ort.InferenceSession.create(new Uint8Array(fs.readFileSync(arq)), op); const abrir = performance.now() - t;
  t = performance.now(); const mix = new ort.Tensor('float32', x, [1, 2, N]);
  const o = await ses.run(novo ? { mix, spec: new ort.Tensor('float32', espectro(x), FORMA_ESPECTRO) } : { mix });
  const som = novo ? voltarAoTempo(o.freq.data, o.tempo.data) : new Float32Array(o.stems.data);
  console.log(`${novo ? 'novo    ' : 'original'} abrir ${(abrir / 1000).toFixed(1)} s · trecho ${((performance.now() - t) / 1000).toFixed(1)} s`);
  await ses.release(); return som;
};
const a = await rodar(process.argv[2], false), b = await rodar(new URL('../../modelo/htdemucs-6s-v1.onnx', import.meta.url).pathname, true);
let sinal = 0, erro = 0; for (let i = 0; i < a.length; i++) { sinal += a[i] ** 2; erro += (a[i] - b[i]) ** 2; }
const db = 10 * Math.log10(sinal / erro);
console.log(`${db > 60 ? 'OK  ' : 'FALHA'} áudio igual ao original: ${db.toFixed(0)} dB (acima de 60 não se ouve diferença)`);
process.exit(db > 60 ? 0 : 1);
