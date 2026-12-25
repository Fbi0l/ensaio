// Web Worker da separação: carrega o onnxruntime-web, baixa o modelo
// (uma vez só, guardado no Cache Storage) e processa o áudio sem travar a tela.
import { separar, N_AMOSTRAS, TAXA, FAIXAS, PASSO, contarBlocos } from './separacao-core.js';
import { wavCabecalho, criarResumo } from './dsp.js';
import { lerTrabalho, salvarPedaco, lerPedacos } from './armazenamento.js';
import { codificarOpus, opusDisponivel } from './opus.js';
import { espectro, voltarAoTempo, FORMA_ESPECTRO } from './espectro.js';

let ort = null;
let sessao = null;
let motorAtual = null;

const avisar = (tipo, dados = {}) => self.postMessage({ tipo, ...dados });

const SEM_INTERNET = 'Não consegui baixar o motor de IA. Confira a internet e tente de novo.';

// Promessa que desiste depois de `ms` (rede travada não pode prender a tela para sempre).
function comPrazo(promessa, ms, mensagem) {
  let id;
  const prazo = new Promise((_, rejeitar) => { id = setTimeout(() => rejeitar(new Error(mensagem)), ms); });
  return Promise.race([promessa, prazo]).finally(() => clearTimeout(id));
}

/** @param comGpu o motor com WebGPU tem o dobro do tamanho: só baixa se for usar a placa */
async function carregarOrt(versao, comGpu) {
  if (ort) return ort;
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${versao}/dist/`;
  avisar('fase', { fase: 'motor' });
  try {
    ort = await comPrazo(import(`${base}${comGpu ? 'ort.all.min.mjs' : 'ort.wasm.min.mjs'}`), 60_000, SEM_INTERNET);
  } catch {
    throw new Error(SEM_INTERNET);
  }
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 4, 8) : 1;
  return ort;
}

async function baixarModelo(url, bytesCertos = 0) {
  const cache = await caches.open('ensaio-modelos-v1');
  const guardado = await cache.match(url);
  if (guardado) {
    avisar('download', { feito: 1, total: 1, doCache: true });
    return new Uint8Array(await guardado.arrayBuffer());
  }
  let resp;
  try {
    resp = await comPrazo(fetch(url), 60_000, 'O download do modelo de IA não começou. Confira a internet.');
  } catch (e) {
    throw new Error(e.message.startsWith('O download') ? e.message : 'Não consegui baixar o modelo de IA. Confira a internet e tente de novo.');
  }
  if (!resp.ok) throw new Error(`Não consegui baixar o modelo de IA (erro ${resp.status}). Tente de novo mais tarde.`);
  const total = bytesCertos || Number(resp.headers.get('content-length')) || 0;
  const leitor = resp.body.getReader();
  const partes = [];
  let feito = 0;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    partes.push(value);
    feito += value.length;
    avisar('download', { feito, total });
  }
  const bytes = new Uint8Array(feito);
  let pos = 0;
  for (const p of partes) { bytes.set(p, pos); pos += p.length; }
  try {
    await cache.put(url, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } }));
  } catch { /* sem espaço para cache: segue sem guardar */ }
  return bytes;
}

/** Libera o espaço de modelos que o app não usa mais (não atrapalha se falhar). */
async function apagarModelosAntigos(urls = []) {
  try { const cache = await caches.open('ensaio-modelos-v1'); for (const u of urls) await cache.delete(u); } catch { /* fica para a próxima */ }
}

// Placa simulada pelo processador (sem GPU de verdade) deixa o WebGPU
// muito mais lento que o WASM: nesse caso, usar o processador direto.
async function webgpuDeVerdade() {
  if (!self.navigator?.gpu) return false;
  const adaptador = await navigator.gpu.requestAdapter().catch(() => null);
  if (!adaptador) return false;
  const info = adaptador.info || {};
  if (adaptador.isFallbackAdapter || info.isFallbackAdapter) return false;
  const nome = `${info.vendor || ''} ${info.architecture || ''} ${info.device || ''} ${info.description || ''}`.toLowerCase();
  return !/swiftshader|llvmpipe|lavapipe|software|microsoft basic render/.test(nome);
}

async function prepararSessao(cfg) {
  const usarGpu = !cfg.forcarWasm && await webgpuDeVerdade();
  await carregarOrt(cfg.ORT_VERSAO, usarGpu);
  const tentativas = [];
  if (usarGpu) tentativas.push({ motor: 'webgpu', url: cfg.MODELO_WEBGPU });
  tentativas.push({ motor: 'wasm', url: cfg.MODELO_WASM, bytes: cfg.BYTES_WASM });

  let ultimoErro;
  for (const t of tentativas) {
    if (sessao && motorAtual === t.motor) return t.motor;
    try {
      avisar('fase', { fase: 'modelo', motor: t.motor });
      const bytes = await baixarModelo(t.url, t.bytes);
      avisar('fase', { fase: 'iniciando', motor: t.motor });
      const opcoes = t.motor === 'webgpu'
        ? { executionProviders: ['webgpu'] }
        // O modelo já vem otimizado: 'disabled' abre em segundos. 'parallel' é pela memória: no modo
        // comum o motor segura blocos grandes para reaproveitar e passa de 1,3 para 2,7 GB.
        : { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled', executionMode: 'parallel', enableCpuMemArena: false, enableMemPattern: false };
      sessao = await ort.InferenceSession.create(bytes, opcoes);
      motorAtual = t.motor;
      if (t.motor === 'wasm') apagarModelosAntigos(cfg.MODELOS_ANTIGOS);
      return t.motor;
    } catch (e) {
      ultimoErro = e;
      sessao = null;
      avisar('aviso', { mensagem: `Motor ${t.motor} indisponível, tentando outro…` });
    }
  }
  throw ultimoErro || new Error('Nenhum motor disponível.');
}

// Placa de vídeo que trava (ex.: Windows derruba a GPU por demora: DEVICE_HUNG)
// deixa o sessao.run() esperando para sempre. Detecta isso e avisa a tela,
// que reinicia a separação pelo processador.
const PRAZO_PRIMEIRO = 180_000; // inclui a compilação dos shaders
const PRAZO_PEDACO = 90_000;
let gpuCaiu = null;
self.addEventListener('unhandledrejection', (ev) => {
  const txt = String(ev.reason?.message || ev.reason || '');
  if (motorAtual === 'webgpu' && /device (was )?lost|gpu|mapasync|dxgi/i.test(txt)) { ev.preventDefault(); gpuCaiu?.(txt); }
});

function comVigia(promessa, ms) {
  let id;
  const falha = new Promise((_, rejeitar) => {
    gpuCaiu = (txt) => rejeitar(Object.assign(new Error(`GPU caiu: ${txt}`), { gpu: true }));
    id = setTimeout(() => rejeitar(Object.assign(new Error('GPU sem resposta'), { gpu: true })), ms);
  });
  return Promise.race([promessa, falha]).finally(() => { clearTimeout(id); gpuCaiu = null; });
}

/** Modelo falso e determinístico (testes): cada faixa = tanh(mistura·k)/6, com uma pequena espera. */
async function modeloDeTeste(x) {
  await new Promise((r) => setTimeout(r, 40));
  const o = new Float32Array(12 * N_AMOSTRAS);
  for (let f = 0; f < 6; f++) for (let c = 0; c < 2; c++) for (let i = 0; i < N_AMOSTRAS; i++) o[(f * 2 + c) * N_AMOSTRAS + i] = Math.tanh(x[c * N_AMOSTRAS + i] * (f + 1)) / 6;
  return o;
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.tipo !== 'separar') return;
  try {
    // modeloDeTeste: só para os testes automáticos (sem baixar o modelo); a tela nunca liga.
    const motor = msg.config.modeloDeTeste ? 'teste' : await prepararSessao(msg.config);
    avisar('fase', { fase: 'separando', motor });
    const inicio = performance.now();
    let pedacos = 0;
    const rodar = msg.config.modeloDeTeste ? modeloDeTeste : async (entrada) => {
      const exec = (async () => {
        const mix = new ort.Tensor('float32', entrada, [1, 2, N_AMOSTRAS]);
        if (motor === 'wasm') {
          const r = await sessao.run({ mix, spec: new ort.Tensor('float32', espectro(entrada), FORMA_ESPECTRO) });
          return voltarAoTempo(r.freq.data, r.tempo.data);
        }
        const saida = await sessao.run({ mix });
        return saida.stems.getData ? await saida.stems.getData() : saida.stems.data;
      })();
      const r = motor === 'webgpu' ? await comVigia(exec, pedacos ? PRAZO_PEDACO : PRAZO_PRIMEIRO) : await exec;
      pedacos++;
      return r;
    };
    // Cada trecho pronto vira Blob por faixa e vai para o IndexedDB (se houver um
    // trabalho): assim a separação continua de onde parou e a música separada não
    // precisa ficar inteira na memória. Sem trabalho, os Blobs ficam numa lista.
    const n = msg.esquerdo.length;
    const total = contarBlocos(n);
    const trabalho = msg.config.trabalho || null;
    const resumo = criarResumo(n, FAIXAS.length);
    const naMemoria = [];
    let feitos = 0;
    if (trabalho) {
      try {
        feitos = (await lerTrabalho(trabalho))?.feitos || 0;
        // Pedaços já prontos entram no resumo (nível e onda).
        for (const p of await lerPedacos(trabalho)) {
          for (let f = 0; f < FAIXAS.length; f++) resumo.adicionar(f, p.bloco * PASSO, new Int16Array(await p.faixas[f].arrayBuffer()));
        }
      } catch { feitos = 0; }
    }
    if (feitos) avisar('retomando', { feitos, total });
    const aoFechar = async (bloco, inicio, partes) => {
      partes.forEach((pcm, f) => resumo.adicionar(f, inicio, pcm));
      const blobs = partes.map((pcm) => new Blob([pcm]));
      if (trabalho) await salvarPedaco(trabalho, bloco, blobs);
      else naMemoria[bloco] = { bloco, faixas: blobs };
    };
    if (feitos < total) {
      await separar(rodar, msg.esquerdo, msg.direito, {
        aoFechar,
        deBloco: feitos,
        aoProgredir: (feito, tot) => avisar('progresso', { feito, total: tot, antes: feitos, segundos: (performance.now() - inicio) / 1000 }),
      });
    }
    const prontos = trabalho ? (await lerPedacos(trabalho)).sort((x, y) => x.bloco - y.bloco) : naMemoria.filter(Boolean);
    if (prontos.length < total) throw new Error('Faltaram pedaços da separação. Tente de novo.');
    // Faixas finais: Opus/Ogg (~10x menor) quando o navegador grava e toca; senão
    // WAV montado dos Blobs guardados, sem copiar o áudio.
    const compactar = msg.config.compactar && await opusDisponivel();
    const prontas = [];
    for (let f = 0; f < FAIXAS.length; f++) {
      let arquivo = null;
      if (compactar) {
        avisar('compactando', { feito: f, total: FAIXAS.length });
        try {
          arquivo = await codificarOpus((async function* () { for (const p of prontos) yield new Int16Array(await p.faixas[f].arrayBuffer()); })(), n);
        } catch { arquivo = null; /* cai para WAV */ }
      }
      prontas.push({ wav: arquivo || new Blob([wavCabecalho(n, 2, TAXA), ...prontos.map((p) => p.faixas[f])], { type: 'audio/wav' }), ...resumo.resultado(f) });
    }
    self.postMessage({ tipo: 'pronto', faixas: prontas, motor });
  } catch (e) {
    if (e.gpu) return avisar('gpu-falhou', { mensagem: e.message });
    avisar('erro', { mensagem: e.message === 'cancelado' ? 'cancelado' : (e.message || String(e)) });
  }
};
