# Teste do app instalável no Chromium (Playwright), servindo o site SEM cabeçalhos
# especiais, como o GitHub Pages: service worker, isolamento (várias threads),
# critérios de instalação do Chrome, uso offline. Também gera as telas do manifesto.
# Uso: python3 testes/teste-instalavel.py
import subprocess, time, sys, os, socket
from playwright.sync_api import sync_playwright

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORTA = 8770
srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(PORTA), '--bind', '127.0.0.1'], cwd=RAIZ, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(50):
    try: socket.create_connection(('127.0.0.1', PORTA), 0.2).close(); break
    except OSError: time.sleep(0.1)
URL = f'http://127.0.0.1:{PORTA}'
falhas = 0
def conferir(ok, msg):
    global falhas
    print(('OK   ' if ok else 'FALHA ') + msg)
    if not ok: falhas += 1

erros = []
try:
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1280, 'height': 800}, reduced_motion='reduce')
        pg = ctx.new_page()
        pg.on('pageerror', lambda e: erros.append(str(e)))
        pg.goto(URL + '/app/')
        pg.wait_for_function('navigator.serviceWorker.controller && self.crossOriginIsolated', timeout=30000)
        conferir(True, 'service worker ativo e página isolada (várias threads liberadas) sem cabeçalhos do servidor')
        conferir(pg.evaluate('typeof SharedArrayBuffer') == 'function', 'SharedArrayBuffer disponível (WASM com threads)')
        cdp = ctx.new_cdp_session(pg)
        inst = cdp.send('Page.getInstallabilityErrors')
        conferir(not inst.get('installabilityErrors'), f"Chrome considera instalável {inst.get('installabilityErrors') or ''}")
        man = cdp.send('Page.getAppManifest')
        conferir(not man.get('errors'), f"manifesto sem erros {man.get('errors') or ''}")
        ort = pg.evaluate("""async () => { try { const o = await import('https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort.all.min.mjs'); return typeof o.InferenceSession; } catch (e) { return 'erro: ' + e.message; } }""")
        conferir(ort == 'function', f'motor de IA (jsDelivr) carrega com o isolamento ligado: {ort}')
        # Música sintética para as telas
        pid = pg.evaluate("""async () => {
          const { gerarMusica } = await import('/testes/musica-sintetica.mjs');
          const { wavBytes, wavInt16, resumoInt16 } = await import('/js/dsp.js');
          const db = await import('/js/armazenamento.js');
          const m = gerarMusica({ bpm: 124, taxa: 44100, anacruse: 0.37 });
          const faixas = {};
          for (const [n, x] of Object.entries(m.faixas)) { const b = wavBytes([x, x], 44100); faixas[n] = { wav: new Blob([b], { type: 'audio/wav' }), ...resumoInt16(wavInt16(b.buffer).pcm) }; }
          const p = { id: db.novoId(), titulo: 'Minha música', duracao: m.duracao, criadoEm: Date.now(), motor: 'teste', faixas };
          await db.salvarProjeto(p);
          return p.id;
        }""")
        pg.goto(f'{URL}/app/estudio.html?id={pid}')
        pg.wait_for_function("document.querySelectorAll('#partes .parte').length > 2", timeout=60000)
        pg.wait_for_timeout(4500)  # espera o aviso sumir
        pg.evaluate("document.querySelectorAll('.aviso, .avisos > *').forEach(e => e.remove())")
        pg.screenshot(path=os.path.join(RAIZ, 'imagens/tela-pc.png'))
        pg.set_viewport_size({'width': 390, 'height': 844})
        pg.wait_for_timeout(600)
        pg.screenshot(path=os.path.join(RAIZ, 'imagens/tela-celular.png'))
        pg.set_viewport_size({'width': 1280, 'height': 800})
        # Offline: as telas abrem e a guia falada toca
        ctx.set_offline(True)
        pg.goto(URL + '/app/')
        try:
            pg.wait_for_function("document.querySelector('main').innerText.includes('Minha música')", timeout=15000); ok = True
        except Exception:
            ok = False; pg.screenshot(path='/tmp/offline-lista.png')
        conferir(ok, 'sem internet: "Minhas músicas" abre e lista a música')
        pg.goto(f'{URL}/app/estudio.html?id={pid}')
        pg.wait_for_function("document.querySelectorAll('#partes .parte').length > 2", timeout=30000)
        guia = pg.evaluate("async () => { const f = await import('/js/ferramentas.js'); const p = await f.carregarPalavras('feminina'); return Object.keys(p).length; }")
        conferir(guia == 17, f'sem internet: estúdio abre e a guia falada carrega ({guia} palavras)')
        ctx.set_offline(False)
        # Botão instalar aparece quando o Chrome oferece a instalação
        pg.goto(URL + '/app/')
        pg.evaluate("window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt() {}, userChoice: Promise.resolve({ outcome: 'dismissed' }) }))")
        conferir(pg.is_visible('#instalar'), 'botão "Instalar app" aparece no topo')
        # iPhone: botão com o passo a passo
        ios = b.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce', user_agent='Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1')
        pi = ios.new_page()
        pi.goto(URL + '/')
        pi.click('#instalar')
        conferir(pi.is_visible('#instalar-ios') and 'Adicionar à Tela de Início' in pi.text_content('#instalar-ios'), 'iPhone: passo a passo de instalação')
        pi.screenshot(path='/tmp/ios-instalar.png')
        b.close()
finally:
    srv.terminate()
conferir(not erros, 'sem erros de JavaScript' + (': ' + ' | '.join(erros) if erros else ''))
print(f'\n{falhas} falha(s)' if falhas else '\nTudo certo.')
sys.exit(1 if falhas else 0)
