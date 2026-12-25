// Desenho da forma de onda colorida por faixa (biblioteca e estúdio).
import { ORDEM_FAIXAS } from './ui.js';

let guardadas = null; // as cores do tema não mudam com o app aberto
export const cores = () => {
  if (guardadas) return guardadas;
  const s = getComputedStyle(document.documentElement);
  const c = Object.fromEntries(ORDEM_FAIXAS.map((n) => [n, s.getPropertyValue(`--faixa-${n}`).trim()]));
  if (c.voz) guardadas = c; // folha de estilo ainda não carregou: não guarda
  return c;
};

/**
 * @param {HTMLCanvasElement} canvas
 * @param {Object} faixas { nome: { picos: Float32Array } }
 * @param {{ ativas?: Set<string>, loop?: {a:number,b:number}|null, marcas?: number[]|null }} [op]
 */
export function desenharOnda(canvas, faixas, op = {}) {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (!w || !h) return;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const c = cores();
  const meio = h / 2;

  if (op.loop) {
    g.fillStyle = 'rgba(255,209,102,.14)';
    g.fillRect(op.loop.a * w, 0, (op.loop.b - op.loop.a) * w, h);
    g.fillStyle = 'rgba(255,209,102,.9)';
    g.fillRect(op.loop.a * w, 0, 2, h);
    g.fillRect(op.loop.b * w - 2, 0, 2, h);
  }

  if (op.marcas && op.marcas.length < w / 3) {
    // Começo de cada compasso (grade do click), bem discreto.
    g.fillStyle = 'rgba(255,255,255,.07)';
    for (const m of op.marcas) g.fillRect(Math.round(m * w), 0, 1, h);
  }

  g.globalCompositeOperation = 'lighter';
  for (const nome of ORDEM_FAIXAS) {
    const f = faixas[nome];
    if (!f?.picos) continue;
    const ativa = !op.ativas || op.ativas.has(nome);
    g.fillStyle = c[nome];
    g.globalAlpha = ativa ? 0.55 : 0.08;
    const p = f.picos, n = p.length, larg = w / n;
    for (let i = 0; i < n; i++) {
      const a = Math.min(1, p[i] * 1.6) * meio * 0.95;
      g.fillRect(i * larg, meio - a, Math.max(1, larg - 0.5), a * 2);
    }
  }
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
}

/**
 * Cursor da música sobre uma onda: escurece o que falta tocar e marca a posição.
 * É um elemento que só desliza (transform), então a onda não é redesenhada a cada quadro.
 */
export function criarCursor(caixa) {
  const el = document.createElement('i');
  el.className = 'cursor';
  el.setAttribute('aria-hidden', 'true');
  caixa.append(el);
  return (progresso) => { el.style.transform = `translateX(${(Math.min(1, Math.max(0, progresso || 0)) * 100).toFixed(3)}%)`; };
}
