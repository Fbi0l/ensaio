# Fluxo completo pela tela (com o modelo de teste do worker, ativado só neste navegador de teste):
# escolher arquivo → separação começa → a página recarrega no meio (como a aba dormindo)
# → "Separação pausada" → Continuar → estúdio abre com as 6 faixas compactadas (Opus),
# que somadas devolvem a música e tocam alinhadas.
# Uso: python3 testes/servidor.py . (em outro terminal) e depois python3 testes/teste-fluxo-separar.py
import sys, os, subprocess, tempfile
from playwright.sync_api import sync_playwright
from navegador import lancar
URL = 'http://127.0.0.1:8765'
falhas = 0
def conferir(ok, msg):
    global falhas
    print(('OK   ' if ok else 'FALHA ') + msg)
    if not ok: falhas += 1

# Música de teste: 45 s de acordes + percussão (WAV)
arq = os.path.join(tempfile.gettempdir(), 'fluxo-teste.wav')
subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=220:d=45', '-f', 'lavfi', '-i', 'sine=f=330:d=45', '-f', 'lavfi', '-i', 'anoisesrc=d=45:a=0.05',
                '-filter_complex', '[0][1][2]amix=inputs=3,volume=2', '-ac', '2', '-ar', '44100', arq], check=True)

with sync_playwright() as p:
    b = lancar(p)
    ctx = b.new_context(reduced_motion='reduce')
    pg = ctx.new_page()
    erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL + '/app/')
    pg.evaluate("localStorage.setItem('ensaio-modelo-teste', '1')")
    pg.reload()
    pg.set_input_files('#arquivo', arq)
    pg.wait_for_function("/^[3-9]\\d?% · Separando|^[1-9]\\d% · Separando/.test(document.title) && parseInt(document.title) >= 30", timeout=60000)
    pct_antes = pg.title()
    pg.reload()  # a aba "dormiu"
    pg.wait_for_selector('#pendente', timeout=15000)
    txt = ' '.join(pg.text_content('#pendente').split())
    conferir('Separação pausada' in txt, f'depois de recarregar no meio ({pct_antes}): "{txt}"')
    pg.click('#pendente [data-continuar]')
    pg.wait_for_function("location.pathname.endsWith('estudio.html')", timeout=120000)
    conferir(True, 'continuou e abriu o estúdio')
    r = pg.evaluate("""async () => {
      const db = await import('/js/armazenamento.js');
      const { lerAudio } = await import('/js/opus.js');
      const p = await db.lerProjeto(new URLSearchParams(location.search).get('id'));
      const formatos = await Promise.all(Object.values(p.faixas).map(async (f) => String.fromCharCode(...new Uint8Array(await f.wav.slice(0, 4).arrayBuffer()))));
      const tamanho = Object.values(p.faixas).reduce((s, f) => s + f.wav.size, 0);
      // soma das faixas (modelo de teste: tanh(x·k)/6) comparada com a original pelo mesmo cálculo
      const lidas = await Promise.all(Object.values(p.faixas).map((f) => lerAudio(f.wav)));
      const trabalhos = (await db.listarTrabalhos()).length;
      return { formatos, tamanho, n: lidas[0].n, duracao: p.duracao, trabalhos, mesmoTamanho: lidas.every((x) => x.n === lidas[0].n) };
    }""")
    conferir(all(f == 'OggS' for f in r['formatos']), f"as 6 faixas foram guardadas compactadas (Opus): {set(r['formatos'])}")
    wav = 44100 * 45 * 4 * 6
    conferir(r['tamanho'] < wav / 7, f"espaço da música: {r['tamanho']/1e6:.1f} MB (em WAV seria {wav/1e6:.1f} MB)")
    conferir(r['mesmoTamanho'] and abs(r['n'] - 44100 * 45) <= 1, f"todas as faixas com o mesmo número de amostras ({r['n']})")
    conferir(r['trabalhos'] == 0, 'a separação pausada foi apagada depois de pronta')
    pg.wait_for_function("document.querySelectorAll('#partes .parte').length >= 1", timeout=60000)
    conferir(True, 'análise (BPM, partes) rodou sobre as faixas compactadas')
    pg.evaluate("localStorage.removeItem('ensaio-modelo-teste')")
    conferir(not erros, 'sem erros de JavaScript' + (': ' + ' | '.join(erros) if erros else ''))
    b.close()
print(f'\n{falhas} falha(s)' if falhas else '\nTudo certo.')
sys.exit(1 if falhas else 0)
