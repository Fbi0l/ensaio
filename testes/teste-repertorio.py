# Repertório e pedal pela tela: criar, adicionar e reordenar músicas, "Tocar ao vivo",
# pedal (próxima/anterior parte e música, ensinar tecla nova), seguir sozinho, apagar música.
# Uso: python3 testes/servidor.py . (em outro terminal) e depois python3 testes/teste-repertorio.py
import sys
from playwright.sync_api import sync_playwright
from navegador import lancar, NOME
URL = 'http://127.0.0.1:8765'
falhas = 0
def conferir(ok, msg):
    global falhas
    print(('OK   ' if ok else 'FALHA ') + msg)
    if not ok: falhas += 1

with sync_playwright() as p:
    b = lancar(p, ['--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL + '/app/')
    ids = pg.evaluate("""async () => {
      const { gerarMusica } = await import('/testes/musica-sintetica.mjs');
      const { wavBytes, wavInt16, resumoInt16 } = await import('/js/dsp.js');
      const db = await import('/js/armazenamento.js');
      const ids = [];
      for (const [i, t] of ['Abertura', 'Louvor', 'Final'].entries()) {
        const m = gerarMusica({ bpm: 110 + 10 * i, taxa: 44100 });
        const faixas = {};
        for (const [n, x] of Object.entries(m.faixas)) { const w = wavBytes([x, x], 44100); faixas[n] = { wav: new Blob([w], { type: 'audio/wav' }), ...resumoInt16(wavInt16(w.buffer).pcm) }; }
        const p = { id: db.novoId(), titulo: t, duracao: m.duracao, criadoEm: Date.now() + i, motor: 'teste', faixas };
        await db.salvarProjeto(p); ids.push(p.id);
      }
      return ids;
    }""")
    pg.reload()
    pg.fill('#nome-repertorio', 'Culto de domingo')
    pg.click('#novo-repertorio button')
    pg.wait_for_selector('.repertorio')
    for t in ['Abertura', 'Louvor', 'Final']:
        pg.select_option('.repertorio select[data-adicionar]', label=t)
        pg.wait_for_function(f"[...document.querySelectorAll('.musicas-rep .nome')].some(e => e.textContent === '{t}')")
    pg.click('.musicas-rep li:nth-child(3) [data-subir]')
    pg.wait_for_timeout(300)
    ordem = pg.eval_on_selector_all('.musicas-rep .nome', 'els => els.map(e => e.textContent)')
    conferir(ordem == ['Abertura', 'Final', 'Louvor'], f'criar, adicionar e reordenar: {ordem}')
    pg.click('.repertorio a.principal')
    pg.wait_for_selector('.barra-repertorio')
    pg.wait_for_function("document.querySelectorAll('#partes .parte').length > 2", timeout=60000)
    info = ' '.join(pg.text_content('.barra-repertorio').split())
    conferir('1 de 3' in info and 'Próxima: Final' in info, f'estúdio em modo repertório: "{info}"')
    # Pedal: próxima/anterior parte
    pg.keyboard.press('PageDown'); pg.wait_for_timeout(200)
    t1 = pg.evaluate("document.getElementById('tempo').textContent.split(' /')[0]")
    pg.keyboard.press('PageDown'); pg.wait_for_timeout(200)
    t2 = pg.evaluate("document.getElementById('tempo').textContent.split(' /')[0]")
    pg.keyboard.press('PageUp'); pg.wait_for_timeout(200)
    t3 = pg.evaluate("document.getElementById('tempo').textContent.split(' /')[0]")
    conferir(t1 != '0:00' and t2 > t1 and t3 == t1, f'pedal pula partes: PageDown {t1} → {t2}, PageUp volta {t3}')
    # Ensinar tecla nova (seta para baixo = próxima parte)
    pg.click('button[data-valor="vs"]')
    pg.click('[data-aprender="proximaParte"]')
    pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(200)
    tecla = pg.text_content('#lista-pedal li:nth-child(2) kbd')
    pg.click('button[data-valor="mixer"]')
    antes = pg.evaluate("document.getElementById('tempo').textContent.split(' /')[0]")
    pg.keyboard.press('ArrowDown'); pg.wait_for_timeout(200)
    depois = pg.evaluate("document.getElementById('tempo').textContent.split(' /')[0]")
    conferir(tecla == '↓' and depois > antes, f'ensinar tecla do pedal: próxima parte = {tecla}; {antes} → {depois}')
    # Próxima música pelo pedal
    pg.keyboard.press(']')
    pg.wait_for_function("document.querySelector('.barra-repertorio')?.textContent.includes('2 de 3')", timeout=30000)
    conferir(pg.text_content('#titulo') == 'Final', 'pedal "]" abre a próxima música (Final, 2 de 3)')
    # Seguir sozinho: chega ao fim e abre a próxima tocando
    pg.wait_for_function("document.querySelectorAll('#partes .parte').length > 2", timeout=60000)
    pg.check('#seguir-sozinho')
    pg.select_option('#contagem-antes', '0')
    # Vai para perto do fim (clicando no fim da onda da 1ª faixa) e toca
    caixa = pg.locator('#trilhas .trilha-onda').first.bounding_box()
    pg.mouse.click(caixa['x'] + caixa['width'] - 2, caixa['y'] + 10)
    pg.click('#tocar')
    pg.wait_for_function("document.querySelector('.barra-repertorio')?.textContent.includes('3 de 3')", timeout=60000)
    if NOME == 'webkit':
        # O Safari não deixa uma página recém-aberta tocar sozinha: a pessoa toca no ▶ (aparece o aviso).
        conferir(pg.text_content('#titulo') == 'Louvor', 'seguir sozinho: no fim abre a próxima (Louvor, 3 de 3)')
    else:
        pg.wait_for_function("document.getElementById('tocar').getAttribute('aria-label') === 'Pausar'", timeout=20000)
        conferir(pg.text_content('#titulo') == 'Louvor', 'seguir sozinho: no fim abre a próxima (Louvor, 3 de 3) e já começa a tocar')
        pg.click('#tocar')
    # Apagar uma música tira do repertório
    pg.goto(URL + '/app/')
    pg.wait_for_selector('.repertorio')
    pg.on('dialog', lambda d: d.accept())
    pg.click(f'[data-apagar="{ids[1]}"]')
    pg.wait_for_function("[...document.querySelectorAll('.musicas-rep .nome')].length === 2", timeout=10000)
    ordem = pg.eval_on_selector_all('.musicas-rep .nome', 'els => els.map(e => e.textContent)')
    conferir(ordem == ['Abertura', 'Final'], f'apagar a música "Louvor" tira do repertório: {ordem}')
    conferir(not erros, 'sem erros de JavaScript' + (': ' + ' | '.join(erros) if erros else ''))
    pg.screenshot(path='/tmp/repertorio.png', full_page=True)
    b.close()
print(f'\n{falhas} falha(s)' if falhas else '\nTudo certo.')
sys.exit(1 if falhas else 0)
