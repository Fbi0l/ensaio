// Mede a velocidade da separação (WASM) com opções diferentes. Só para testes: não faz parte do app.
import { espectro, voltarAoTempo, FORMA_ESPECTRO } from '../js/espectro.js';

self.onmessage = async ({ data: { threads, opt, pedacos, versao, url } }) => {
  try {
    const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${versao}/dist/`;
    self.postMessage({ tipo: 'fase', fase: 'baixando o motor' });
    const ort = await import(`${base}ort.wasm.min.mjs`);
    ort.env.wasm.wasmPaths = base;
    ort.env.wasm.numThreads = threads;
    const cache = await caches.open('ensaio-modelos-v1');
    let resp = await cache.match(url);
    const doCache = !!resp;
    if (!resp) { resp = await fetch(url); await cache.put(url, resp.clone()); }
    self.postMessage({ tipo: 'fase', fase: 'lendo o modelo' });
    const bytes = new Uint8Array(await resp.arrayBuffer());
    self.postMessage({ tipo: 'fase', fase: 'abrindo o modelo' });
    let t = performance.now();
    const sessao = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: opt, executionMode: 'parallel', enableCpuMemArena: false, enableMemPattern: false });
    const criar = (performance.now() - t) / 1000;
    const N = 343980, x = new Float32Array(2 * N);
    for (let i = 0; i < x.length; i++) x[i] = Math.sin(i * 0.01) * 0.3 + (Math.random() - 0.5) * 0.1;
    self.postMessage({ tipo: 'fase', fase: 'separando' });
    const tempos = [];
    let soma = 0;
    for (let k = 0; k < pedacos; k++) {
      t = performance.now();
      const o = await sessao.run({ mix: new ort.Tensor('float32', x, [1, 2, N]), spec: new ort.Tensor('float32', espectro(x), FORMA_ESPECTRO) });
      const s = voltarAoTempo(o.freq.data, o.tempo.data);
      tempos.push((performance.now() - t) / 1000);
      soma = 0; for (let i = 0; i < s.length; i += 997) soma += s[i];
      self.postMessage({ tipo: 'pedaco', k, s: tempos[k] });
    }
    self.postMessage({ tipo: 'fim', criar, tempos, doCache, conferencia: soma });
  } catch (e) { self.postMessage({ tipo: 'erro', mensagem: String(e?.message || e) }); }
};
