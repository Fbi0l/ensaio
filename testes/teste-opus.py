# Faixas compactadas (Opus/Ogg) no Chromium: gravar e ler de volta sem sair do lugar.
# Mede: tamanho, mesmo número de amostras, sincronia (estalos no mesmo lugar),
# qualidade (relação sinal/ruído) e a duração que o <audio> enxerga.
# Uso: python3 testes/servidor.py . (em outro terminal) e depois python3 testes/teste-opus.py
import sys, json
from playwright.sync_api import sync_playwright
from navegador import lancar
falhas = 0
def conferir(ok, msg):
    global falhas
    print(('OK   ' if ok else 'FALHA ') + msg)
    if not ok: falhas += 1
with sync_playwright() as p:
    b = lancar(p); pg = b.new_page(); pg.goto('http://127.0.0.1:8765/app/')
    r = pg.evaluate("""async () => {
      const o = await import('/js/opus.js');
      const { wavBytes } = await import('/js/dsp.js');
      const { PASSO } = await import('/js/separacao-core.js');
      if (!(await o.opusDisponivel())) return { sem: true };
      const taxa = 44100, n = Math.round(taxa * 63.37);
      // Música de teste: tons + estalos a cada 0,5 s (para medir a sincronia)
      const l = new Float32Array(n), r = new Float32Array(n);
      for (let i = 0; i < n; i++) { const t = i / taxa; l[i] = 0.3 * Math.sin(2 * Math.PI * 220 * t) + 0.1 * Math.sin(2 * Math.PI * 1760 * t); r[i] = 0.3 * Math.sin(2 * Math.PI * 330 * t); }
      const estalos = [];
      for (let t = 0.25; t < n / taxa - 0.3; t += 0.5) { const i0 = Math.round(t * taxa); estalos.push(i0); for (let k = 0; k < 200; k++) { const v = 0.8 * Math.exp(-k / 30) * (k % 2 ? 1 : -1); l[i0 + k] += v; r[i0 + k] += v; } }
      const pcm = new Int16Array(2 * n); for (let i = 0; i < n; i++) { pcm[2 * i] = Math.max(-1, Math.min(1, l[i])) * 32767; pcm[2 * i + 1] = Math.max(-1, Math.min(1, r[i])) * 32767; }
      // Em pedaços, como a separação entrega
      async function* pedacos() { for (let i = 0; i < n; i += PASSO) yield pcm.subarray(2 * i, 2 * Math.min(n, i + PASSO)); }
      const t0 = performance.now();
      const ogg = await o.codificarOpus(pedacos(), n);
      const tCod = performance.now() - t0;
      const t1 = performance.now();
      const lido = await o.lerAudio(ogg);
      const tDec = performance.now() - t1;
      // Sincronia: atraso por correlação no começo, meio e fim (tem de ser pequeno e constante)
      const atrasoEm = (ini) => { let melhor = 0, mv = -Infinity; for (let lag = -120; lag <= 120; lag++) { let c = 0; for (let i = ini; i < ini + taxa; i += 2) c += pcm[2 * i] * lido.pcm[2 * (i + lag)]; if (c > mv) { mv = c; melhor = lag; } } return melhor; };
      const atrasos = [atrasoEm(taxa * 2), atrasoEm(Math.floor(n / 2)), atrasoEm(n - taxa * 3)];
      const lag = atrasos[1];
      // Qualidade (sinal/ruído) com o atraso compensado
      let s = 0, e = 0; for (let i = taxa; i < n - taxa; i++) { const a = pcm[2 * i], d = lido.pcm[2 * (i + lag)] - a; s += a * a; e += d * d; }
      const pior = Math.max(...atrasos.map(Math.abs)), deriva = Math.max(...atrasos) - Math.min(...atrasos);
      // Duração no <audio>
      const el = new Audio(URL.createObjectURL(ogg)); await new Promise((ok) => { el.onloadedmetadata = ok; el.onerror = ok; });
      const wav = wavBytes([l, r], taxa).length;
      // Caminho do player (o que se ouve): o navegador decodifica a 48 kHz
      const { reamostrar } = await import('/js/transpor-core.js');
      const ab = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await ogg.arrayBuffer());
      const ref48 = reamostrar(l, taxa / 48000, Math.round(n * 48000 / taxa));
      const ouvido = ab.getChannelData(0);
      let lagPlayer = 0, mvp = -Infinity;
      for (let g = -120; g <= 120; g++) { let c = 0; for (let i = 96000; i < 144000; i += 2) c += ref48[i] * ouvido[i + g]; if (c > mvp) { mvp = c; lagPlayer = g; } }
      return { n, nLido: lido.n, taxaLida: lido.taxa, ogg: ogg.size, wav, tCod, tDec, pior, deriva, atrasos, snr: 10 * Math.log10(s / e), lagPlayer, durAudio: el.duration, dur: n / taxa };
    }""")
    if r.get('sem'): print('Este Chromium não grava Opus.'); sys.exit(1)
    conferir(r['nLido'] == r['n'] and r['taxaLida'] == 44100, f"mesmo número de amostras ({r['nLido']} de {r['n']}) a 44,1 kHz")
    conferir(r['ogg'] < r['wav'] / 7, f"tamanho: {r['ogg']/1e6:.2f} MB contra {r['wav']/1e6:.2f} MB em WAV ({r['wav']/r['ogg']:.1f}x menor)")
    conferir(r['pior'] / 44.1 < 1.5 and r['deriva'] <= 1, f"sincronia: atraso {r['pior']/44.1:.2f} ms, igual no começo, meio e fim {r['atrasos']} (não escorrega)")
    conferir(abs(r['lagPlayer']) <= 1, f"player (o que se ouve): atraso {r['lagPlayer']/48:.2f} ms")
    conferir(r['snr'] > 20, f"qualidade: sinal/ruído {r['snr']:.1f} dB")
    conferir(abs(r['durAudio'] - r['dur']) < 0.03, f"o <audio> vê a duração certa ({r['durAudio']:.3f} s; certo {r['dur']:.3f} s)")
    print(f"     gravar {r['tCod']:.0f} ms e ler {r['tDec']:.0f} ms para {r['dur']:.0f} s de áudio estéreo")
    b.close()
print(f'\n{falhas} falha(s)' if falhas else '\nTudo certo.')
sys.exit(1 if falhas else 0)
