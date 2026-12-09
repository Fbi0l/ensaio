// Componentes de tela reaproveitados: avisos, abas deslizantes, revelar ao rolar, ícones.

export function avisar(texto, tipo = '') {
  let caixa = document.getElementById('avisos');
  if (!caixa) {
    caixa = document.createElement('div');
    caixa.id = 'avisos';
    caixa.setAttribute('role', 'status');
    caixa.setAttribute('aria-live', 'polite');
    document.body.append(caixa);
  }
  const el = document.createElement('div');
  el.className = `aviso vidro vidro-forte ${tipo}`;
  el.textContent = texto;
  caixa.append(el);
  setTimeout(() => el.remove(), tipo === 'erro' ? 7000 : 4000);
}

/** Abas com pílula de vidro que desliza até a aba ativa. Setas navegam. */
export function abas(container, aoTrocar) {
  const botoes = [...container.querySelectorAll('button[role="tab"]')];
  let pilula = container.querySelector('.pilula');
  if (!pilula) { pilula = document.createElement('span'); pilula.className = 'pilula'; pilula.setAttribute('aria-hidden', 'true'); container.prepend(pilula); }
  const mover = (b) => {
    pilula.style.width = `${b.offsetWidth}px`;
    pilula.style.transform = `translateX(${b.offsetLeft}px)`;
  };
  const ativar = (b, foco) => {
    botoes.forEach((x) => { x.setAttribute('aria-selected', x === b); x.tabIndex = x === b ? 0 : -1; });
    mover(b);
    if (foco) b.focus();
    aoTrocar?.(b.dataset.valor);
  };
  botoes.forEach((b, i) => {
    b.addEventListener('click', () => ativar(b));
    b.addEventListener('keydown', (e) => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); ativar(botoes[(i + d + botoes.length) % botoes.length], true); }
    });
  });
  const inicial = botoes.find((b) => b.getAttribute('aria-selected') === 'true') || botoes[0];
  requestAnimationFrame(() => { botoes.forEach((x) => { x.tabIndex = x === inicial ? 0 : -1; }); mover(inicial); });
  window.addEventListener('resize', () => mover(botoes.find((b) => b.getAttribute('aria-selected') === 'true') || inicial));
  return { ativar: (valor) => ativar(botoes.find((b) => b.dataset.valor === valor)) };
}

export function revelarAoRolar() {
  const els = document.querySelectorAll('.revelar');
  if (!('IntersectionObserver' in window)) { els.forEach((e) => e.classList.add('visivel')); return; }
  const obs = new IntersectionObserver((entradas) => {
    for (const en of entradas) if (en.isIntersecting) { en.target.classList.add('visivel'); obs.unobserve(en.target); }
  }, { threshold: 0.15 });
  els.forEach((e) => obs.observe(e));
}

export const NOMES_FAIXAS = {
  voz: 'Voz', guitarra: 'Guitarra', baixo: 'Baixo', bateria: 'Bateria', piano: 'Piano', outros: 'Outros',
};
export const ORDEM_FAIXAS = ['voz', 'guitarra', 'baixo', 'bateria', 'piano', 'outros'];

const P = {
  play: '<path d="M8 5v14l11-7z"/>',
  pause: '<path d="M7 5h4v14H7zM13 5h4v14h-4z"/>',
  voltar: '<path d="M11 18V6l-8.5 6zM20 18V6l-8.5 6z"/>',
  loop: '<path d="M7 7h10v3l4-4-4-4v3H5v6h2zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2z"/>',
  camera: '<path d="M17 10.5V7a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-3.5l4 4v-11z"/>',
  gravar: '<circle cx="12" cy="12" r="7"/>',
  parar: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  baixar: '<path d="M5 20h14v-2H5zm7-3 6-6h-4V3h-4v8H6z"/>',
  lixo: '<path d="M6 7h12l-1 13H7zm3-4h6l1 2h4v2H4V5h4z"/>',
  mais: '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/>',
  sair: '<path d="M10 17l1.4-1.4-2.6-2.6H20v-2H8.8l2.6-2.6L10 7l-5 5zM4 5h6V3H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h6v-2H4z"/>',
  musica: '<path d="M12 3v10.6A4 4 0 1 0 14 17V7h4V3z"/>',
};
export const icone = (n) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${P[n]}</svg>`;

export function escapar(t) {
  return String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function baixarArquivo(blob, nome) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

export function nomeArquivo(t) {
  return String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\s.-]/g, '').trim().replace(/\s+/g, ' ') || 'musica';
}
