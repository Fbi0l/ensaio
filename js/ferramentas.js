// Ponte entre a tela e o worker das ferramentas (análise, tom e VS),
// mais a guia falada (palavras gravadas em /audio/guia/).
// Dois workers: o pesado (análise, tom, VS) e o do click/guia, que não pode esperar na fila.
const workers = {};
let proximo = 0;
const pendentes = new Map();

function obterWorker(fila) {
  if (workers[fila]) return workers[fila];
  const worker = workers[fila] = new Worker(new URL('./ferramentas.worker.js', import.meta.url), { type: 'module' });
  worker.onmessage = (ev) => {
    const m = ev.data;
    const p = pendentes.get(m.id);
    if (!p) return;
    if (m.tipo === 'progresso') return p.aoAvisar?.(m);
    pendentes.delete(m.id);
    if (m.tipo === 'pronto') p.resolve(m.resultado); else p.reject(new Error(m.mensagem));
  };
  worker.onerror = (e) => {
    for (const [id, p] of pendentes) if (p.fila === fila) { p.reject(new Error(e.message || 'Falha no processamento.')); pendentes.delete(id); }
    delete workers[fila];
  };
  return worker;
}

function pedir(acao, dados, aoAvisar, fila = 'pesado') {
  const id = ++proximo;
  return new Promise((resolve, reject) => {
    pendentes.set(id, { resolve, reject, aoAvisar, fila });
    obterWorker(fila).postMessage({ id, acao, dados });
  });
}

export const analisarMusica = (faixas, aoAvisar) => pedir('analisar', { faixas }, aoAvisar);
export const transporFaixa = (blob, semitons) => pedir('transpor', { blob, semitons });
export const montarVS = (dados, aoAvisar) => pedir('vs', dados, aoAvisar);
export const calcularPicos = (blob) => pedir('picos', { blob });
export const faixaDeClick = (dados) => pedir('click', dados, null, 'click');
export const faixaDeGuia = (dados) => pedir('guia', dados, null, 'click');
export const emWav = (blob) => pedir('wav', { blob });
export const compactarFaixa = (blob) => pedir('compactar', { blob });

/** Este navegador grava e toca faixas compactadas (Opus)? */
export function podeCompactar() {
  try { return typeof AudioEncoder !== 'undefined' && new Audio().canPlayType('audio/ogg; codecs=opus') !== ''; } catch { return false; }
}

// ---------- Guia falada ----------
export const VOZES_GUIA = { masculina: 'Masculina', feminina: 'Feminina' };
const PALAVRAS = ['intro', 'verso', 'pre-refrao', 'refrao', 'ponte', 'solo', 'instrumental', 'interludio', 'final', 'volta', 'tag', 'um', 'dois', 'tres', 'quatro', 'cinco', 'seis'];
const cacheVozes = new Map();

/** Palavras da guia decodificadas a 44,1 kHz mono: { verso: Float32Array, ... } */
export function carregarPalavras(voz = 'masculina') {
  if (cacheVozes.has(voz)) return cacheVozes.get(voz);
  const p = (async () => {
    const ctx = new OfflineAudioContext(1, 1, 44100);
    const base = new URL(`../audio/guia/${voz}/`, import.meta.url);
    const pares = await Promise.all(PALAVRAS.map(async (w) => {
      const r = await fetch(new URL(`${w}.mp3`, base));
      if (!r.ok) throw new Error('Não consegui carregar a voz da guia.');
      const buf = await ctx.decodeAudioData(await r.arrayBuffer());
      return [w, new Float32Array(buf.getChannelData(0))];
    }));
    return Object.fromEntries(pares);
  })();
  p.catch(() => cacheVozes.delete(voz));
  cacheVozes.set(voz, p);
  return p;
}
