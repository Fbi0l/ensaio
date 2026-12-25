# A grade de compassos na onda acompanha o BPM (a onda só é redesenhada quando algo muda).
# Uso: com o servidor rodando, python3 testes/teste-grade.py
import sys
from playwright.sync_api import sync_playwright
from navegador import lancar
URL = 'http://127.0.0.1:8765'
with sync_playwright() as p:
    b = lancar(p); pg = b.new_context(viewport={'width': 1366, 'height': 900}, reduced_motion='reduce').new_page()
    erros = []; pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL + '/app/index.html')
    pid = pg.evaluate("""async () => {
      const { wavBytes, wavInt16, resumoInt16 } = await import('/js/dsp.js'); const db = await import('/js/armazenamento.js');
      const x = new Float32Array(44100 * 60).map((_, i) => Math.sin(i * 0.05) * 0.2), faixas = {};
      for (const n of ['voz', 'guitarra', 'baixo', 'bateria', 'piano', 'outros']) { const w = wavBytes([x, x], 44100); faixas[n] = { wav: new Blob([w], { type: 'audio/wav' }), ...resumoInt16(wavInt16(w.buffer).pcm) }; }
      const analise = { versao: 3, bpm: 80, compasso: 4, primeiroTempo: 0.5, tom: { tonica: 0, menor: false, nome: 'C' }, partes: [{ inicio: 0, nome: 'intro', numero: null, pular: false }] };
      const id = db.novoId(); await db.salvarProjeto({ id, titulo: 'Grade', duracao: 60, criadoEm: 1, faixas, analise }); return id; }""")
    pg.goto(f'{URL}/app/estudio.html?id={pid}'); pg.wait_for_selector('#partes .parte')
    pg.wait_for_timeout(2500)
    foto = lambda: pg.evaluate("['#canvas-onda', '[data-trilha=voz] canvas'].map(s => document.querySelector(s).toDataURL())")
    pg.click('button[data-valor="vs"]')
    falhas = 0; antes = foto()
    for _ in range(12):
        pg.click('#bpm-mais'); depois = foto()
        falhas += sum(x == y for x, y in zip(antes, depois)); antes = depois
    pg.select_option('#compasso', '6'); texto = pg.text_content('#info-grade')
    ok = [(falhas == 0, f'12 mudanças de BPM redesenham a grade ({falhas} sem redesenhar)'), ('6/8' in texto, f'6 tempos aparecem como 6/8: {texto}'), (not erros, f'sem erros de JavaScript {erros or ""}')]
    for o, m in ok: print('OK  ' if o else 'FALHA', m)
    b.close(); sys.exit(0 if all(o for o, _ in ok) else 1)
