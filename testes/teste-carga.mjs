// Teste de carga: tempo e pico de memória das etapas pesadas do app com músicas longas.
// Cada medição roda num processo novo (o pico de memória é o do processo inteiro,
// entrada incluída), como uma aba do navegador processando aquela música.
// Uso: node testes/teste-carga.mjs [minutos...]   (padrão: 3 6 10 15)
// A separação usa um "modelo falso" (devolve silêncio na hora): mede só o que o app
// gasta em volta do modelo. O tempo do modelo de IA é medido em teste-modelo.py.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TAXA = 44100;
const ETAPAS = ['separacao', 'analise', 'tom', 'vs'];
const NOMES = { separacao: 'Separação (sem o modelo)', analise: 'Análise (BPM, tom, partes)', tom: 'Mudar o tom (5 faixas)', vs: 'Montar a VS (.zip completo)' };

async function musica(minutos) {
  const { gerarMusica } = await import('./musica-sintetica.mjs');
  const m = gerarMusica({ bpm: 124, taxa: TAXA, anacruse: 0.37 });
  const n = Math.round(minutos * 60 * TAXA);
  const faixas = {};
  for (const [nome, x] of Object.entries(m.faixas)) {
    const y = new Float32Array(n);
    for (let i = 0; i < n; i += x.length) y.set(x.subarray(0, Math.min(x.length, n - i)), i);
    faixas[nome] = y;
  }
  return { faixas, n, duracao: n / TAXA };
}

const PASTA = '/tmp/ensaio-carga';
const NOMES_FAIXAS = ['bateria', 'baixo', 'outros', 'voz', 'guitarra', 'piano'];

/** Gera as faixas uma vez em disco (WAV 16 bits estéreo, como o app guarda). */
async function prepararArquivos(minutos) {
  const { existsSync, mkdirSync, writeFileSync } = await import('node:fs');
  const dir = `${PASTA}/${minutos}`;
  if (NOMES_FAIXAS.every((f) => existsSync(`${dir}/${f}.wav`))) return;
  mkdirSync(dir, { recursive: true });
  const { wavBytes } = await import('../js/dsp.js');
  const { faixas } = await musica(minutos);
  for (const [k, v] of Object.entries(faixas)) writeFileSync(`${dir}/${k}.wav`, wavBytes([v, v], TAXA));
}

async function medir(etapa, minutos) {
  const { readFileSync } = await import('node:fs');
  // Só o que o app teria na memória: os WAV das 6 faixas.
  const wavs = Object.fromEntries(NOMES_FAIXAS.map((k) => {
    const b = readFileSync(`${PASTA}/${minutos}/${k}.wav`);
    return [k, b.buffer.slice(b.byteOffset, b.byteOffset + b.length)];
  }));
  const n = (wavs.voz.byteLength - 44) / 4;
  const duracao = n / TAXA;
  globalThis.gc?.();
  const base = process.resourceUsage().maxRSS * 1024;
  const t0 = performance.now();
  if (etapa === 'separacao') {
    const { separar, N_AMOSTRAS } = await import('../js/separacao-core.js');
    const { wavCabecalho, criarResumo } = await import('../js/dsp.js');
    // Como no app: áudio decodificado na tela + cópia enviada ao worker
    const l = new Float32Array(n), r = new Float32Array(n);
    const lw = new Float32Array(l), rw = new Float32Array(r);
    const falso = new Float32Array(6 * 2 * N_AMOSTRAS);
    // Como o worker: cada trecho vira Blob (no navegador vai para o IndexedDB/disco)
    const resumo = criarResumo(n, 6);
    const pedacos = [];
    await separar(async () => falso, lw, rw, { aoFechar: (b, inicio, partes) => { partes.forEach((p, f) => resumo.adicionar(f, inicio, p)); pedacos[b] = partes.map((p) => new Blob([p])); } });
    const prontas = [0, 1, 2, 3, 4, 5].map((f) => ({ wav: new Blob([wavCabecalho(n, 2, TAXA), ...pedacos.map((p) => p[f])]), ...resumo.resultado(f) }));
    if (!prontas.length) throw new Error();
  } else if (etapa === 'analise') {
    const { monoReduzido } = await import('../js/dsp.js');
    const { analisar, QUADRO_ENERGIA } = await import('../js/analise-core.js');
    let mix = null, harmonico = null, baixo = null, taxa = 22050;
    const energias = {};
    for (const [nome, buf] of Object.entries(wavs)) {
      const { mono: x, taxa: t } = monoReduzido(buf);
      taxa = t;
      if (!mix) { mix = new Float32Array(x.length); harmonico = new Float32Array(x.length); }
      for (let k = 0; k < x.length; k++) { mix[k] += x[k]; if (nome !== 'bateria') harmonico[k] += x[k]; }
      if (nome === 'baixo') baixo = x;
      const passo = Math.round(QUADRO_ENERGIA * taxa);
      const e = new Float32Array(Math.ceil(x.length / passo));
      for (let q = 0; q < e.length; q++) { let s = 0; for (let k = q * passo; k < Math.min(x.length, (q + 1) * passo); k++) s += x[k] * x[k]; e[q] = Math.sqrt(s / passo); }
      energias[nome] = e;
    }
    analisar({ mix, harmonico, baixo, energias, taxa });
  } else if (etapa === 'tom') {
    const dsp = await import('../js/dsp.js');
    const { transporWav } = await import('../js/transpor-core.js');
    const novos = [];
    for (const nome of ['voz', 'guitarra', 'baixo', 'piano', 'outros']) novos.push(new Blob([transporWav(wavs[nome], 2, dsp)])); // o app guarda o tom novo das 5 faixas
  } else if (etapa === 'vs') {
    const { readdirSync } = await import('node:fs');
    const dir = fileURLToPath(new URL('../audio/guia/masculina/', import.meta.url));
    const palavras = {};
    for (const f of readdirSync(dir)) {
      const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', dir + f, '-f', 'f32le', '-ac', '1', '-ar', String(TAXA), '-']);
      palavras[f.replace('.mp3', '')] = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
    }
    const { montarVS } = await import('../js/vs-core.js');
    const { criarZip } = await import('../js/zip.js');
    const P = 60 / 124 * 4;
    const partes = [];
    for (let t = 0, i = 0; t < duracao - P * 8; t += P * 8, i++) partes.push({ inicio: t, nome: ['intro', 'verso', 'refrao', 'ponte'][i % 4], numero: null, pular: i === 3 });
    const arquivos = montarVS({ faixas: wavs, volumes: {}, grade: { bpm: 124, compasso: 4, primeiroTempo: 0.37 }, partes, duracao, palavras,
      op: { separadas: true, click: true, guia: true, lr: true, contagem: true, pular: true, som: 'classico', acento: true, titulo: 'Carga', tom: 'G' } });
    const zip = criarZip(arquivos);
    if (!zip.size) throw new Error();
  }
  const seg = (performance.now() - t0) / 1000;
  const pico = process.resourceUsage().maxRSS * 1024;
  const armazenamento = Object.values(wavs).reduce((s, b) => s + b.byteLength, 0);
  return { etapa, minutos, segundos: seg, picoMB: pico / 2 ** 20, acimaDaEntradaMB: (pico - base) / 2 ** 20, armazenamentoMB: armazenamento / 2 ** 20 };
}

// ---------- Processo filho: uma medição ----------
if (process.argv[2] === '--preparar') {
  await prepararArquivos(Number(process.argv[3]));
  process.exit(0);
}
if (process.argv[2] === '--medir') {
  const r = await medir(process.argv[3], Number(process.argv[4]));
  process.stdout.write(JSON.stringify(r));
  process.exit(0);
}

// ---------- Processo principal: tabela ----------
const minutos = process.argv.slice(2).map(Number).filter(Boolean);
const lista = minutos.length ? minutos : [3, 6, 10, 15];
const resultados = [];
for (const m of lista) {
  execFileSync(process.execPath, ['--max-old-space-size=8192', fileURLToPath(import.meta.url), '--preparar', String(m)]);
  for (const etapa of ETAPAS) {
    try {
      const saida = execFileSync(process.execPath, ['--expose-gc', '--max-old-space-size=8192', fileURLToPath(import.meta.url), '--medir', etapa, String(m)], { maxBuffer: 1e6 }).toString();
      const r = JSON.parse(saida);
      resultados.push(r);
      console.log(`${String(m).padStart(2)} min  ${NOMES[etapa].padEnd(30)} ${r.segundos.toFixed(1).padStart(6)} s   pico ${r.picoMB.toFixed(0).padStart(5)} MB  (${r.acimaDaEntradaMB.toFixed(0)} MB além das faixas)`);
    } catch (e) {
      console.log(`${String(m).padStart(2)} min  ${NOMES[etapa].padEnd(30)} FALHOU: ${String(e.message).split('\n')[0]}`);
    }
  }
  const a = resultados.find((r) => r.minutos === m);
  if (a) console.log(`        Espaço no aparelho para guardar as 6 faixas: ${a.armazenamentoMB.toFixed(0)} MB\n`);
}
console.log(JSON.stringify(resultados));
