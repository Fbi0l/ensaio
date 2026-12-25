// Service worker do Ensaio (app instalável):
// 1) guarda o app para abrir sem internet (rede primeiro, cópia guardada se cair);
// 2) guarda o motor de IA (onnxruntime-web, versão fixa) para separar sem internet;
// 3) acrescenta COOP/COEP: libera várias threads no processamento pelo processador
//    (o GitHub Pages não deixa configurar esses cabeçalhos);
// 4) recebe músicas do menu "Compartilhar" do Android.
// O modelo de IA fica no cache próprio do worker de separação (ensaio-modelos-v1).

const VERSAO = 'ensaio-app-v3';
const CACHE_APP = VERSAO;
const CACHE_MOTOR = 'ensaio-motor-v1';
const CACHE_COMPARTILHADO = 'ensaio-compartilhado';

const VOZES = ['masculina', 'feminina'];
const PALAVRAS = ['intro', 'verso', 'pre-refrao', 'refrao', 'ponte', 'solo', 'instrumental', 'interludio', 'final', 'volta', 'tag', 'um', 'dois', 'tres', 'quatro', 'cinco', 'seis'];

// Tudo que o app precisa para abrir sem internet (conferido por testes/teste-pwa.mjs).
const ARQUIVOS = [
  './', 'index.html', 'termos.html', 'privacidade.html', 'manifest.webmanifest',
  'app/', 'app/index.html', 'app/estudio.html',
  'css/vidro.css', 'css/app.css',
  'icones/icone.svg', 'icones/icone-192.png', 'icones/icone-512.png', 'icones/icone-maskable-192.png', 'icones/icone-maskable-512.png', 'icones/apple-touch-icon.png', 'icones/favicon-32.png',
  'js/analise-core.js', 'js/ao-vivo.js', 'js/armazenamento.js', 'js/audio-util.js', 'js/biblioteca.js', 'js/click-core.js',
  'js/config.js', 'js/controle-ao-vivo.js', 'js/dsp.js', 'js/espectro.js', 'js/estudio.js', 'js/ferramentas.js', 'js/ferramentas.worker.js', 'js/gravador.js',
  'js/instalar.js', 'js/limites.js', 'js/mixer.js', 'js/opus.js', 'js/repertorios.js', 'js/onda.js', 'js/separacao-core.js', 'js/separador.js', 'js/separador.worker.js',
  'js/transpor-core.js', 'js/trilhas.js', 'js/ui.js', 'js/vs-core.js', 'js/zip.js',
  ...VOZES.flatMap((v) => PALAVRAS.map((p) => `audio/guia/${v}/${p}.mp3`)),
];

const base = new URL('./', self.location).href;

self.addEventListener('install', (ev) => {
  ev.waitUntil((async () => {
    const cache = await caches.open(CACHE_APP);
    // Um arquivo que falhe não pode impedir a instalação: guarda o que der.
    await Promise.all(ARQUIVOS.map((a) => cache.add(new Request(new URL(a, base), { cache: 'no-cache' })).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (ev) => {
  ev.waitUntil((async () => {
    for (const nome of await caches.keys()) {
      if (nome.startsWith('ensaio-app-') && nome !== CACHE_APP) await caches.delete(nome);
    }
    if (self.registration.navigationPreload) await self.registration.navigationPreload.disable().catch(() => {});
    await self.clients.claim();
  })());
});

/** Cópia da resposta com os cabeçalhos de isolamento (só para arquivos do próprio site). */
function isolar(resp) {
  if (!resp || resp.status === 0 || resp.type === 'opaque' || resp.type === 'opaqueredirect') return resp;
  const h = new Headers(resp.headers);
  h.set('Cross-Origin-Opener-Policy', 'same-origin');
  h.set('Cross-Origin-Embedder-Policy', 'credentialless');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
}

async function redePrimeiro(ev) {
  const req = ev.request;
  const cache = await caches.open(CACHE_APP);
  try {
    // no-cache: sempre confere com o servidor (rápido quando não mudou: 304). Sem isso o
    // cache de 10 min do GitHub Pages misturava arquivos novos e antigos depois de publicar.
    const resp = await fetch(req.mode === 'navigate' ? req.url : req, { cache: 'no-cache' });
    if (resp.ok && req.method === 'GET') cache.put(req, resp.clone()).catch(() => {});
    return isolar(resp);
  } catch {
    const guardada = await cache.match(req, { ignoreSearch: req.mode === 'navigate' })
      || (req.mode === 'navigate' ? await cache.match(new URL('app/index.html', base)) : null);
    if (guardada) return isolar(guardada);
    return new Response('Sem internet e este arquivo ainda não foi guardado.', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
  }
}

async function motorGuardado(req) {
  const cache = await caches.open(CACHE_MOTOR);
  const guardado = await cache.match(req);
  if (guardado) return guardado;
  const resp = await fetch(req);
  if (resp.ok) cache.put(req, resp.clone()).catch(() => {});
  return resp;
}

async function receberCompartilhado(ev) {
  const dados = await ev.request.formData();
  const arquivo = dados.get('musica');
  if (arquivo && typeof arquivo !== 'string') {
    const cache = await caches.open(CACHE_COMPARTILHADO);
    await cache.put(new URL('app/__compartilhado', base), new Response(arquivo, {
      headers: { 'content-type': arquivo.type || 'audio/mpeg', 'x-nome': encodeURIComponent(arquivo.name || 'Música compartilhada') },
    }));
  }
  return Response.redirect(new URL('app/?compartilhado=1', base).href, 303);
}

self.addEventListener('fetch', (ev) => {
  const req = ev.request;
  const url = new URL(req.url);
  if (req.method === 'POST' && url.href.startsWith(new URL('app/compartilhar', base).href)) {
    ev.respondWith(receberCompartilhado(ev));
    return;
  }
  if (req.method !== 'GET') return;
  // Motor de IA com versão fixa na URL: nunca muda, então guarda para sempre.
  if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.startsWith('/npm/onnxruntime-web@')) {
    ev.respondWith(motorGuardado(req));
    return;
  }
  if (url.origin === self.location.origin && url.href.startsWith(base)) {
    // Partes de áudio/vídeo (Range) vão direto: o cache não guarda respostas 206.
    if (req.headers.has('range')) return;
    // O modelo de IA (62 MB) já é guardado pelo worker da separação: aqui seria uma 2ª cópia.
    if (url.href.startsWith(new URL('modelo/', base).href)) return;
    ev.respondWith(redePrimeiro(ev));
  }
});
