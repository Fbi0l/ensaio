# Auditoria das páginas públicas e do app: nenhum terceiro nem cookie ao abrir (LGPD: rastreamento
# só com consentimento — aqui não há nenhum) e acessibilidade WCAG 2.2 AA com o axe-core.
# Uso: python3 testes/servidor.py . (em outro terminal) e depois python3 testes/teste-acessibilidade.py
import os, subprocess, sys
if not os.path.exists('/tmp/axe/package/axe.min.js'):
    os.makedirs('/tmp/axe', exist_ok=True); subprocess.run('npm pack -s axe-core@4 >/dev/null && tar xzf axe-core-*.tgz', shell=True, cwd='/tmp/axe', check=True)
falhas = 0
import json
from playwright.sync_api import sync_playwright
from navegador import lancar
AXE = open('/tmp/axe/package/axe.min.js').read()
with sync_playwright() as p:
    b = lancar(p)
    for pagina in ['/', '/termos.html', '/privacidade.html', '/app/']:
        for vp in ({'width': 1280, 'height': 900}, {'width': 390, 'height': 844}):
            ctx = b.new_context(viewport=vp, reduced_motion='reduce'); pg = ctx.new_page()
            externos = set()
            pg.on('request', lambda r: externos.add(r.url.split('/')[2]) if not r.url.startswith('http://127.0.0.1') and r.url.startswith('http') else None)
            pg.goto('http://127.0.0.1:8765' + pagina); pg.wait_for_timeout(2500)
            pg.add_script_tag(content=AXE)
            r = pg.evaluate("async () => { const r = await axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }); return r.violations.map(v => ({ id: v.id, impacto: v.impact, n: v.nodes.length, ex: v.nodes[0].target.join(' '), msg: v.nodes[0].failureSummary.split('\\n')[1] })); }")
            cookies = ctx.cookies()
            if vp['width'] == 1280 and pagina in ('/termos.html', '/privacidade.html'): pg.screenshot(path=f"/tmp/doc{pagina.replace('/', '_')}.png", full_page=False)
            if externos or cookies or r: falhas += 1
            print(f"{pagina:20} {vp['width']}px  terceiros: {sorted(externos) or 'nenhum'}  cookies: {len(cookies)}  violações WCAG: {len(r)}")
            for v in r: print('     ', v)
            ctx.close()
    b.close()
sys.exit(1 if falhas else 0)
