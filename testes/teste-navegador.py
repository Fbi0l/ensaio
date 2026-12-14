# Teste de ponta a ponta do estúdio (Playwright; NAVEGADOR=webkit para o motor do Safari), com música sintética.
# Uso: python3 testes/servidor.py . (em outro terminal) e depois python3 testes/teste-navegador.py
import json, time, zipfile, io, sys
from playwright.sync_api import sync_playwright
from navegador import lancar
URL='http://127.0.0.1:8765'
erros=[]
with sync_playwright() as p:
    b=lancar(p, ['--autoplay-policy=no-user-gesture-required'])
    ctx=b.new_context(viewport={'width':1366,'height':900}, reduced_motion='reduce', accept_downloads=True)
    pg=ctx.new_page()
    pg.on('console', lambda m: erros.append(f'{m.type}: {m.text}') if m.type in ('error','warning') else None)
    pg.on('pageerror', lambda e: erros.append(f'pageerror: {e}'))
    pg.goto(URL+'/app/index.html')
    pid=pg.evaluate("""async () => {
      const { gerarMusica } = await import('/testes/musica-sintetica.mjs');
      const { wavBytes, wavInt16, resumoInt16 } = await import('/js/dsp.js');
      const db = await import('/js/armazenamento.js');
      const m = gerarMusica({ bpm: 124, taxa: 44100, anacruse: 0.37 });
      const faixas = {};
      for (const [n, x] of Object.entries(m.faixas)) { const b = wavBytes([x, x], 44100); faixas[n] = { wav: new Blob([b], { type: 'audio/wav' }), ...resumoInt16(wavInt16(b.buffer).pcm) }; }
      const p = { id: db.novoId(), titulo: 'Música de teste', duracao: m.duracao, criadoEm: Date.now(), motor: 'teste', faixas };
      await db.salvarProjeto(p);
      return p.id;
    }""")
    t0=time.time()
    pg.goto(f'{URL}/app/estudio.html?id={pid}')
    pg.wait_for_function("document.getElementById('info-grade').textContent.includes('BPM') && !document.getElementById('info-grade').textContent.startsWith('…')", timeout=120000)
    print('análise em', round(time.time()-t0,1),'s ->', pg.text_content('#info-grade'))
    pg.wait_for_timeout(1500)
    print('partes na barra:', pg.eval_on_selector_all('#partes .parte', 'els => els.map(e => e.textContent)'))
    print('tom options:', pg.eval_on_selector_all('#tom option', 'els => els.map(e => e.textContent)')[4:9])
    pg.screenshot(path='/tmp/est-mixer.png', full_page=True)
    pg.click('button[data-valor="vs"]')
    pg.wait_for_timeout(500)
    pg.screenshot(path='/tmp/est-vs.png', full_page=True)
    # Tocar com contagem
    pg.select_option('#contagem-antes', '1')
    pg.click('#tocar'); pg.wait_for_timeout(500)
    print('contando?', pg.get_attribute('#tocar','class'))
    pg.wait_for_timeout(2500)
    print('tempo após contagem+toque:', pg.text_content('#tempo'))
    pg.click('#tocar'); pg.wait_for_timeout(300)
    # Pular a ponte e trocar nome
    nomes=pg.eval_on_selector_all('#lista-partes select', 'els => els.map(e => e.value)')
    print('nomes', nomes)
    # Mudar o tom +2
    t1=time.time()
    pg.select_option('#tom','2')
    pg.wait_for_function("!document.getElementById('tom').disabled && document.getElementById('tom-status').textContent===''", timeout=120000)
    print('tom +2 em', round(time.time()-t1,1),'s; selecionado:', pg.eval_on_selector('#tom','e=>e.selectedOptions[0].textContent'))
    # Exportar VS
    with pg.expect_download(timeout=180000) as d:
        pg.click('#baixar-vs')
    dl=d.value
    caminho='/tmp/vs-navegador.zip'; dl.save_as(caminho)
    z=zipfile.ZipFile(caminho); print('zip:', dl.suggested_filename, [(i.filename, i.file_size) for i in z.infolist()], 'teste:', z.testzip())
    # Recarregar: ajustes salvos?
    pg.reload(); pg.wait_for_function("/^\\d/.test(document.getElementById('info-grade').textContent) && document.querySelectorAll('#tom option').length > 5", timeout=60000)
    pg.wait_for_timeout(1000)
    print('depois de recarregar, tom =', pg.eval_on_selector('#tom','e=>e.value'), 'contagem =', pg.eval_on_selector('#contagem-antes','e=>e.value'))
    pg.set_viewport_size({'width':390,'height':844})
    pg.wait_for_timeout(400)
    pg.screenshot(path='/tmp/est-celular.png', full_page=True)
    pg.click('button[data-valor="vs"]'); pg.wait_for_timeout(400)
    pg.screenshot(path='/tmp/est-celular-vs.png', full_page=True)
    b.close()
print('ERROS:', *erros, sep='\n  ')
