# Depois de publicar, o app pega a versão nova na hora, mesmo com o cache de 10 min do
# GitHub Pages (simulado com Cache-Control: max-age=600). Uso: python3 testes/teste-atualizacao.py
# Simula o GitHub Pages (Cache-Control: max-age=600) e publica uma versão nova de um arquivo:
# a página tem de pegar a nova na hora, através do service worker.
import http.server, threading, os, shutil, time
from playwright.sync_api import sync_playwright
ORIGEM=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAIZ='/tmp/site-cache'; shutil.rmtree(RAIZ, ignore_errors=True); shutil.copytree(ORIGEM, RAIZ, ignore=shutil.ignore_patterns('.git','testes'))
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s,*a,**k): super().__init__(*a, directory=RAIZ, **k)
    def end_headers(s): s.send_header('Cache-Control','max-age=600'); super().end_headers()
    def log_message(s,*a): pass
srv=http.server.ThreadingHTTPServer(('127.0.0.1',8771),H); threading.Thread(target=srv.serve_forever,daemon=True).start()
with sync_playwright() as p:
    b=p.chromium.launch(); pg=b.new_page(); pg.goto('http://127.0.0.1:8771/app/')
    pg.wait_for_function('navigator.serviceWorker.controller && self.crossOriginIsolated', timeout=30000)
    pg.evaluate("fetch('/js/zip.js').then(r => r.text())")
    with open(RAIZ+'/js/zip.js','a') as f: f.write('\n// VERSAO-NOVA\n')
    os.utime(RAIZ+'/js/zip.js', None); time.sleep(1.1)
    pg.reload(); pg.wait_for_timeout(1500)
    ok = pg.evaluate("fetch('/js/zip.js').then(r => r.text()).then(t => t.includes('VERSAO-NOVA'))")
    print(('OK   ' if ok else 'FALHA ') + 'arquivo publicado de novo chega na hora, sem esperar o cache')
    b.close()
srv.shutdown()
import sys; sys.exit(0 if ok else 1)
