// Faixas visíveis separadamente: uma linha por instrumento com a própria onda,
// na cor da faixa, alinhada com a barra de partes (como numa multitrack).
// A onda só é redesenhada quando algo muda (mudo, loop, tamanho, picos); durante a
// reprodução só o cursor desliza, para não pesar.
import { escapar } from './ui.js';
import { cores, criarCursor } from './onda.js';

/**
 * @param container elemento onde as linhas entram
 * @param op { ordem: string[], nomes: {nome: rótulo}, picos: {nome: Float32Array}, mixer }
 */
export function criarTrilhas(container, { ordem, nomes, picos, mixer }) {
  container.innerHTML = ordem.map((n) => `
    <div class="trilha" data-trilha="${n}" style="--cor-faixa:var(--faixa-${n})">
      <div class="trilha-nome">
        <span>${escapar(nomes[n])}</span>
        <button class="mini" data-mudo="${n}" aria-pressed="false" aria-label="Silenciar ${escapar(nomes[n])}" title="Mudo">M</button>
        <button class="mini" data-solo="${n}" aria-pressed="false" aria-label="Ouvir só ${escapar(nomes[n])}" title="Solo">S</button>
      </div>
      <div class="trilha-onda"><canvas aria-hidden="true"></canvas></div>
    </div>`).join('');

  const linhas = ordem.map((n) => {
    const el = container.querySelector(`[data-trilha="${n}"]`);
    return {
      nome: n, el, canvas: el.querySelector('canvas'), chave: '',
      mudo: el.querySelector('[data-mudo]'), solo: el.querySelector('[data-solo]'),
      cursor: criarCursor(el.querySelector('.trilha-onda')),
    };
  });
  let dados = { ...picos };
  let versao = 0; // muda quando chegam picos novos

  container.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.mudo) mixer.alternarMudo(b.dataset.mudo);
    if (b.dataset.solo) mixer.alternarSolo(b.dataset.solo);
  });

  // Clicar ou arrastar numa onda leva àquele ponto da música.
  let arrastando = null;
  const irPara = (e) => {
    const r = arrastando.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    mixer.irPara(x * (mixer.duracao || 0));
  };
  container.addEventListener('pointerdown', (e) => {
    const alvo = e.target.closest('.trilha-onda');
    if (!alvo) return;
    arrastando = alvo;
    alvo.setPointerCapture(e.pointerId);
    irPara(e);
  });
  container.addEventListener('pointermove', (e) => { if (arrastando) irPara(e); });
  container.addEventListener('pointerup', () => { arrastando = null; });
  container.addEventListener('pointercancel', () => { arrastando = null; });

  /** Desenha a onda de uma linha (só quando algo muda; o cursor desliza por cima). */
  function desenharOndaDaLinha(l, { w, h, dpr, ativa, loop, marcas, maior }) {
    l.canvas.width = Math.round(w * dpr); l.canvas.height = Math.round(h * dpr);
    const g = l.canvas.getContext('2d');
    g.scale(dpr, dpr);
    if (loop) {
      g.fillStyle = 'rgba(255,209,102,.14)';
      g.fillRect(loop.a * w, 0, (loop.b - loop.a) * w, h);
    }
    if (marcas && marcas.length < w / 4) {
      g.fillStyle = 'rgba(255,255,255,.06)';
      for (const m of marcas) g.fillRect(Math.round(m * w), 0, 1, h);
    }
    const p = dados[l.nome];
    if (!p) return;
    g.fillStyle = cores()[l.nome] || '#ff9f1c';
    g.globalAlpha = ativa ? 0.9 : 0.22;
    const meio = h / 2;
    // Normaliza pela própria faixa (instrumento baixo também aparece), mas sem
    // ampliar mais de ~6x: faixa quase vazia (só vazamento) aparece quase vazia.
    let max = 0;
    for (const v of p) if (v > max) max = v;
    const k = max > 0 ? 0.92 / Math.max(max, maior * 0.15) : 0;
    const colunas = Math.max(1, Math.floor(w));
    for (let x = 0; x < colunas; x++) {
      const i0 = Math.floor((x / colunas) * p.length), i1 = Math.max(i0 + 1, Math.floor(((x + 1) / colunas) * p.length));
      let m = 0;
      for (let i = i0; i < i1; i++) if (p[i] > m) m = p[i];
      const a = Math.max(0.5, m * k * meio);
      g.fillRect(x, meio - a, 1, a * 2);
    }
  }

  /** Atualiza botões e ondas (chamado quando algo muda no mixer, não a cada quadro). */
  function desenhar({ loop, ativas, marcas }) {
    const dpr = window.devicePixelRatio || 1;
    let maior = 0;
    for (const p of Object.values(dados)) if (p) for (const v of p) if (v > maior) maior = v;
    const chaveMarcas = marcas ? `${marcas.length}/${marcas[0]}/${marcas.at(-1)}` : '';
    for (const l of linhas) {
      const c = mixer.canais.get(l.nome);
      l.mudo.setAttribute('aria-pressed', c.mudo);
      l.solo.setAttribute('aria-pressed', c.solo);
      const ativa = ativas.has(l.nome);
      l.el.classList.toggle('inativo', !ativa);
      const w = l.canvas.clientWidth, h = l.canvas.clientHeight;
      if (!w || !h) continue;
      const chave = `${w}x${h}@${dpr}:${ativa}:${versao}:${loop ? `${loop.a}-${loop.b}` : ''}:${chaveMarcas}`;
      if (chave === l.chave) continue;
      desenharOndaDaLinha(l, { w, h, dpr, ativa, loop, marcas, maior });
      l.chave = chave;
    }
  }

  return {
    desenhar,
    /** Leva o cursor das linhas para a posição (0–1). Chamado a cada quadro. */
    posicionar(progresso) { for (const l of linhas) l.cursor(progresso); },
    /** Troca a onda resumida por uma mais detalhada quando ela fica pronta. */
    atualizarPicos(novos) { dados = { ...dados, ...novos }; versao++; },
  };
}
