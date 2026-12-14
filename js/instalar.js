// App instalável: registra o service worker, mostra o botão "Instalar app"
// (PC e Android) ou o passo a passo do iPhone, e entrega à tela as músicas
// abertas pelo sistema ("Abrir com" no PC) ou compartilhadas (Android).
import { avisar } from './ui.js';

const raiz = new URL('../', import.meta.url);
const ehIOS = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const instalado = () => matchMedia('(display-mode: standalone), (display-mode: window-controls-overlay)').matches || navigator.standalone === true;

// Safari (e todo navegador do iPhone) não aceita COEP credentialless: recarregar não isola.
const ehWebKit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent);

/** Recarrega uma vez para o service worker aplicar o isolamento (várias threads). */
function recarregarParaIsolar(ocupado) {
  if (ehWebKit || self.crossOriginIsolated || ocupado() || sessionStorage.getItem('ensaio-isolar')) return;
  sessionStorage.setItem('ensaio-isolar', '1');
  location.reload();
}

export async function registrar({ ocupado = () => false } = {}) {
  if (!('serviceWorker' in navigator)) return;
  try {
    await navigator.serviceWorker.register(new URL('sw.js', raiz), { scope: raiz.pathname });
    if (navigator.serviceWorker.controller) recarregarParaIsolar(ocupado);
    else navigator.serviceWorker.addEventListener('controllerchange', () => recarregarParaIsolar(ocupado), { once: true });
  } catch { /* sem service worker o app funciona normalmente, só não fica offline */ }
}

function dialogoIOS() {
  let d = document.getElementById('instalar-ios');
  if (!d) {
    d = document.createElement('dialog');
    d.id = 'instalar-ios';
    d.className = 'vidro vidro-forte dialogo';
    d.innerHTML = `
      <h2>Instalar no iPhone ou iPad</h2>
      <ol>
        <li>Abra esta página no <b>Safari</b>.</li>
        <li>Toque em <b>Compartilhar</b> <span aria-hidden="true">(o quadrado com a seta para cima)</span>.</li>
        <li>Escolha <b>Adicionar à Tela de Início</b> e toque em <b>Adicionar</b>.</li>
      </ol>
      <p class="suave">O Ensaio aparece como app, abre em tela cheia e funciona sem internet depois da primeira música.</p>
      <form method="dialog"><button class="botao principal">Entendi</button></form>`;
    document.body.append(d);
  }
  d.showModal();
}

/** Coloca o botão "Instalar app" no topo (some quando já está instalado). */
export function botaoInstalar(onde = document.querySelector('.topo')) {
  if (!onde || instalado()) return;
  const b = document.createElement('button');
  b.className = 'botao instalar';
  b.id = 'instalar';
  b.type = 'button';
  b.hidden = true;
  b.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v12m0 0 5-5m-5 5-5-5M5 21h14"/></svg> Instalar app';
  onde.append(b);
  let pedido = null;
  if (ehIOS) {
    b.hidden = false;
    b.addEventListener('click', dialogoIOS);
    return;
  }
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    pedido = e;
    b.hidden = false;
  });
  b.addEventListener('click', async () => {
    if (!pedido) return;
    pedido.prompt();
    const { outcome } = await pedido.userChoice;
    pedido = null;
    if (outcome === 'accepted') b.hidden = true;
  });
  window.addEventListener('appinstalled', () => {
    b.hidden = true;
    avisar('Ensaio instalado! Ele está no menu iniciar / tela inicial.', 'ok');
  });
}

/**
 * Músicas que chegam de fora: "Abrir com Ensaio" (PC) e "Compartilhar" (Android).
 * @param {(arquivo: File) => void} aoReceber
 */
export async function receberArquivos(aoReceber) {
  if ('launchQueue' in window) {
    window.launchQueue.setConsumer(async (params) => {
      const h = params.files?.[0];
      if (h) aoReceber(await h.getFile());
    });
  }
  if (new URLSearchParams(location.search).has('compartilhado')) {
    history.replaceState(null, '', location.pathname);
    try {
      const cache = await caches.open('ensaio-compartilhado');
      const chave = new URL('app/__compartilhado', raiz);
      const resp = await cache.match(chave);
      if (!resp) return avisar('Não recebi a música compartilhada. Tente de novo.', 'erro');
      const nome = decodeURIComponent(resp.headers.get('x-nome') || 'Música compartilhada');
      const blob = await resp.blob();
      await cache.delete(chave);
      aoReceber(new File([blob], nome, { type: blob.type }));
    } catch {
      avisar('Não consegui abrir a música compartilhada.', 'erro');
    }
  }
}
