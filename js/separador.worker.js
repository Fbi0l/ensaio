// Web Worker da separação: carrega o onnxruntime-web, baixa o modelo
// (uma vez só, guardado no Cache Storage) e processa o áudio sem travar a tela.
import { separar, N_AMOSTRAS, TAXA } from './separacao-core.js';
import { wavCabecalho, resumoInt16 } from './dsp.js';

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

async function carregarOrt(versao) {
  if (ort) return ort;
  const base = `https://cdn.jsdelivr.net/npm/onnxruntime-web@${versao}/dist/`;
  avisar('fase', { fase: 'motor' });
  try {
    ort = await comPrazo(import(`${base}ort.all.min.mjs`), 60_000, SEM_INTERNET);
  } catch {
    throw new Error(SEM_INTERNET);
  }
  ort.env.wasm.wasmPaths = base;
  ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(navigator.hardwareConcurrency || 4, 8) : 1;
  return ort;
}

async function baixarModelo(url) {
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
  const total = Number(resp.headers.get('content-length')) || 0;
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
  await carregarOrt(cfg.ORT_VERSAO);
  const temWebGPU = await webgpuDeVerdade();
  const tentativas = [];
  if (temWebGPU && !cfg.forcarWasm) tentativas.push({ motor: 'webgpu', url: cfg.MODELO_WEBGPU });
  tentativas.push({ motor: 'wasm', url: cfg.MODELO_WASM });

  let ultimoErro;
  for (const t of tentativas) {
    if (sessao && motorAtual === t.motor) return t.motor;
    try {
      avisar('fase', { fase: 'modelo', motor: t.motor });
      const bytes = await baixarModelo(t.url);
      avisar('fase', { fase: 'iniciando', motor: t.motor });
      const opcoes = t.motor === 'webgpu'
        ? { executionProviders: ['webgpu'] }
        // 'disabled' evita estourar a memória ao converter os pesos fp16
        : { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled', enableCpuMemArena: false, enableMemPattern: false };
      sessao = await ort.InferenceSession.create(bytes, opcoes);
      motorAtual = t.motor;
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

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.tipo !== 'separar') return;
  try {
    const motor = await prepararSessao(msg.config);
    avisar('fase', { fase: 'separando', motor });
    const inicio = performance.now();
    let pedacos = 0;
    const rodar = async (entrada) => {
      const exec = (async () => {
        const saida = await sessao.run({ mix: new ort.Tensor('float32', entrada, [1, 2, N_AMOSTRAS]) });
        return saida.stems.getData ? await saida.stems.getData() : saida.stems.data;
      })();
      const r = motor === 'webgpu' ? await comVigia(exec, pedacos ? PRAZO_PEDACO : PRAZO_PRIMEIRO) : await exec;
      pedacos++;
      return r;
    };
    const faixas = await separar(rodar, msg.esquerdo, msg.direito,
      (feito, total) => avisar('progresso', { feito, total, segundos: (performance.now() - inicio) / 1000 }),
      () => false); // cancelar = a tela descarta o worker (separador.js)
    // Cada faixa já sai como arquivo WAV (Blob): a tela não precisa montar nada
    // e o navegador pode guardar o Blob fora da memória da aba.
    const prontas = faixas.map((pcm) => ({
      wav: new Blob([wavCabecalho(pcm.length / 2, 2, TAXA), pcm], { type: 'audio/wav' }),
      ...resumoInt16(pcm),
    }));
    self.postMessage({ tipo: 'pronto', faixas: prontas, motor });
  } catch (e) {
    if (e.gpu) return avisar('gpu-falhou', { mensagem: e.message });
    avisar('erro', { mensagem: e.message === 'cancelado' ? 'cancelado' : (e.message || String(e)) });
  }
};
