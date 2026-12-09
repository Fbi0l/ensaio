// Web Worker da separação: carrega o onnxruntime-web, baixa o modelo
// (uma vez só, guardado no Cache Storage) e processa o áudio sem travar a tela.
import { separar, N_AMOSTRAS } from './separacao-core.js';

let ort = null;
let sessao = null;
let motorAtual = null;
let cancelar = false;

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

self.onmessage = async (ev) => {
  const msg = ev.data;
  if (msg.tipo === 'cancelar') { cancelar = true; return; }
  if (msg.tipo !== 'separar') return;
  cancelar = false;
  try {
    const motor = await prepararSessao(msg.config);
    avisar('fase', { fase: 'separando', motor });
    const inicio = performance.now();
    const rodar = async (entrada) => {
      const saida = await sessao.run({ mix: new ort.Tensor('float32', entrada, [1, 2, N_AMOSTRAS]) });
      return saida.stems.getData ? await saida.stems.getData() : saida.stems.data;
    };
    const faixas = await separar(rodar, msg.esquerdo, msg.direito,
      (feito, total) => avisar('progresso', { feito, total, segundos: (performance.now() - inicio) / 1000 }),
      () => cancelar);
    const transferir = faixas.flat().map((c) => c.buffer);
    self.postMessage({ tipo: 'pronto', faixas, motor }, transferir);
  } catch (e) {
    avisar('erro', { mensagem: e.message === 'cancelado' ? 'cancelado' : (e.message || String(e)) });
  }
};
