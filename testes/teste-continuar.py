# Separação que continua de onde parou, no Chromium de verdade (IndexedDB + worker),
# com o "modelo de teste" do worker (sem baixar o modelo de IA):
# 1) separa de uma vez; 2) separa, "a aba dorme" no meio (worker descartado) e continua;
# os WAV têm de ser idênticos. 3) a tela mostra "Separação pausada" com Continuar/Descartar.
# Uso: python3 testes/servidor.py . (em outro terminal) e depois python3 testes/teste-continuar.py
import sys
from playwright.sync_api import sync_playwright
from navegador import lancar
URL = 'http://127.0.0.1:8765'
falhas = 0
def conferir(ok, msg):
    global falhas
    print(('OK   ' if ok else 'FALHA ') + msg)
    if not ok: falhas += 1

with sync_playwright() as p:
    b = lancar(p)
    pg = b.new_page(reduced_motion='reduce')
    erros = []
    pg.on('pageerror', lambda e: erros.append(str(e)))
    pg.goto(URL + '/app/')
    r = pg.evaluate("""async () => {
      const sep = await import('/js/separador.js');
      const db = await import('/js/armazenamento.js');
      const { contarBlocos } = await import('/js/separacao-core.js');
      const n = 44100 * 50;
      const mk = () => { const l = new Float32Array(n), r = new Float32Array(n); for (let i = 0; i < n; i++) { l[i] = 0.5 * Math.sin(i * 0.003) * Math.sin(i * 0.00007); r[i] = 0.4 * Math.cos(i * 0.0041); } return { esquerdo: l, direito: r }; };
      const total = contarBlocos(n);
      const hash = async (blob) => { const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()); return [...new Uint8Array(d)].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join(''); };
      // 1) de uma vez
      const a = await sep.separarAudio(mk(), () => {}, { modeloDeTeste: true });
      // 2) com interrupção
      const id = db.novoId();
      await db.salvarTrabalho({ id, titulo: 'Teste', total, feitos: 0, criadoEm: Date.now(), arquivo: new Blob(['x']), nomeArquivo: 't.wav' });
      let parou = false;
      const primeira = sep.separarAudio(mk(), (m) => { if (m.tipo === 'progresso' && m.feito >= 3 && !parou) { parou = true; sep.cancelarSeparacao(); } }, { modeloDeTeste: true, trabalho: id }).catch((e) => e.message);
      const motivo = await primeira;
      const guardados = (await db.lerTrabalho(id)).feitos;
      const msgs = [];
      const c = await sep.separarAudio(mk(), (m) => msgs.push(m.tipo + (m.feitos ? ':' + m.feitos : '')), { modeloDeTeste: true, trabalho: id });
      const ha = await Promise.all(Object.values(a.faixas).map((f) => hash(f.wav)));
      const hc = await Promise.all(Object.values(c.faixas).map((f) => hash(f.wav)));
      const nivelIgual = Object.keys(a.faixas).every((k) => Math.abs(a.faixas[k].nivel - c.faixas[k].nivel) < 1e-6);
      const picosIguais = Object.keys(a.faixas).every((k) => a.faixas[k].picos.every((v, i) => Math.abs(v - c.faixas[k].picos[i]) < 1e-6));
      await db.apagarTrabalho(id);
      return { total, motivo, guardados, retomou: msgs.find((m) => m.startsWith('retomando')), iguais: ha.join() === hc.join(), nivelIgual, picosIguais, tamanho: c.faixas.voz.wav.size };
    }""")
    conferir(r['motivo'] == 'cancelado', f"separação interrompida no meio (worker descartado, como a aba dormindo)")
    conferir(r['guardados'] >= 3, f"pedaços prontos ficaram guardados no aparelho: {r['guardados']} de {r['total']}")
    conferir(bool(r['retomou']), f"continuou de onde parou ({r['retomou']})")
    conferir(r['iguais'], 'as 6 faixas saíram idênticas às da separação sem interrupção (SHA-256)')
    conferir(r['nivelIgual'] and r['picosIguais'], 'nível e forma de onda iguais')
    conferir(r['tamanho'] == 44 + 44100 * 50 * 4, f"WAV montado dos pedaços com o tamanho certo ({r['tamanho']} bytes)")
    # 3) aviso na tela
    pg.evaluate("""async () => { const db = await import('/js/armazenamento.js'); await db.salvarTrabalho({ id: 'pausada', titulo: 'Música pausada', total: 10, feitos: 4, criadoEm: Date.now(), arquivo: new Blob(['x'], { type: 'audio/wav' }), nomeArquivo: 'm.wav', tipo: 'audio/wav' }); }""")
    pg.reload()
    pg.wait_for_selector('#pendente', timeout=10000)
    txt = pg.text_content('#pendente')
    conferir('Música pausada' in txt and '40%' in txt, f"tela mostra a separação pausada: {' '.join(txt.split())}")
    pg.screenshot(path='/tmp/pendente.png')
    pg.click('#pendente [data-descartar]')
    pg.wait_for_timeout(500)
    resta = pg.evaluate("async () => (await (await import('/js/armazenamento.js')).listarTrabalhos()).length")
    conferir(resta == 0 and not pg.is_visible('#pendente'), 'Descartar apaga a separação pausada')
    conferir(not erros, 'sem erros de JavaScript' + (': ' + ' | '.join(erros) if erros else ''))
    b.close()
print(f'\n{falhas} falha(s)' if falhas else '\nTudo certo.')
sys.exit(1 if falhas else 0)
