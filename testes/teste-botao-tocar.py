# Botão tocar/pausar: toques no centro (no símbolo), lentos e rápidos, no PC e no celular,
# logo depois de abrir a música (quando a análise troca o click/guia e a tela termina de montar).
# Uso: python3 testes/servidor.py . (em outro terminal) e depois python3 testes/teste-botao-tocar.py
import sys
from playwright.sync_api import sync_playwright
from navegador import lancar
falhas = 0
URL='http://127.0.0.1:8765'
with sync_playwright() as p:
    b=lancar(p, ['--autoplay-policy=no-user-gesture-required'])
    for celular in (False, True):
        ctx=b.new_context(viewport={'width':390,'height':844} if celular else {'width':1366,'height':900}, reduced_motion='reduce', has_touch=celular, is_mobile=celular)
        pg=ctx.new_page(); pg.goto(URL+'/app/index.html')
        pid=pg.evaluate("""async () => { const { gerarMusica } = await import('/testes/musica-sintetica.mjs'); const { wavBytes, wavInt16, resumoInt16 } = await import('/js/dsp.js'); const db = await import('/js/armazenamento.js');
          const m = gerarMusica({ bpm: 124, taxa: 44100 }); const faixas = {}; for (const [n, x] of Object.entries(m.faixas)) { const w = wavBytes([x, x], 44100); faixas[n] = { wav: new Blob([w], { type: 'audio/wav' }), ...resumoInt16(wavInt16(w.buffer).pcm) }; }
          const pr = { id: db.novoId(), titulo: 'Teste play', duracao: m.duracao, criadoEm: Date.now(), motor: 'teste', faixas }; await db.salvarProjeto(pr); return pr.id; }""")
        pg.goto(f'{URL}/app/estudio.html?id={pid}'); pg.wait_for_function("document.getElementById('info-grade').textContent.includes('BPM')", timeout=60000)
        for intervalo in (900, 250):
            res=[]; ok=True
            for i in range(8):
                box=pg.locator('#tocar').bounding_box(); cx=box['x']+box['width']/2; cy=box['y']+box['height']/2
                if celular: pg.touchscreen.tap(cx, cy)
                else:
                    pg.mouse.move(cx, cy); pg.mouse.down(); pg.wait_for_timeout(110); pg.mouse.up()
                pg.wait_for_timeout(intervalo)
                rot = pg.evaluate("document.getElementById('tocar').getAttribute('aria-label')")
                esperado = 'Pausar' if i % 2 == 0 else 'Tocar'
                res.append('✓' if rot == esperado else '✗')
                if rot != esperado: ok=False
            pg.wait_for_timeout(1200)
            final = pg.evaluate("document.getElementById('tocar').getAttribute('aria-label')")
            if not (ok and final == 'Tocar'): falhas += 1
            print('celular' if celular else 'PC     ', f'toques a cada {intervalo} ms:', ''.join(res), '| no fim:', final, '| OK' if ok and final == 'Tocar' else '| FALHA')
        ctx.close()
    b.close()
sys.exit(1 if falhas else 0)
