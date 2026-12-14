// Teste da análise: BPM, "1" do compasso, tom e partes numa música sintética.
// Uso: node testes/teste-analise.mjs
import { analisar, QUADRO_ENERGIA, NOMES_PARTES } from '../js/analise-core.js';
import { gerarMusica } from './musica-sintetica.mjs';

function rms(x, taxa) {
  const passo = Math.round(QUADRO_ENERGIA * taxa);
  const out = new Float32Array(Math.ceil(x.length / passo));
  for (let q = 0; q < out.length; q++) {
    let s = 0;
    for (let i = q * passo; i < Math.min(x.length, (q + 1) * passo); i++) s += x[i] * x[i];
    out[q] = Math.sqrt(s / passo);
  }
  return out;
}

let falhas = 0;
const conferir = (ok, msg) => { console.log(`${ok ? 'OK  ' : 'FALHA'} ${msg}`); if (!ok) falhas++; };

for (const caso of [{ bpm: 124, anacruse: 0.37 }, { bpm: 72, anacruse: 0.9 }, { bpm: 132, anacruse: 0.05 }]) {
  const m = gerarMusica(caso);
  const { faixas, taxa } = m;
  const n = faixas.voz.length;
  const mix = new Float32Array(n), harmonico = new Float32Array(n);
  for (const [nome, f] of Object.entries(faixas)) for (let i = 0; i < n; i++) { mix[i] += f[i]; if (nome !== 'bateria') harmonico[i] += f[i]; }
  const energias = Object.fromEntries(Object.entries(faixas).map(([k, v]) => [k, rms(v, taxa)]));
  const t0 = performance.now();
  const r = analisar({ mix, harmonico, baixo: faixas.baixo, energias, taxa });
  console.log(`\n== ${caso.bpm} BPM (${((performance.now() - t0) / 1000).toFixed(1)} s de análise)`);
  conferir(Math.abs(r.bpm - caso.bpm) < 0.5, `BPM ${r.bpm} (certo: ${caso.bpm})`);
  conferir(r.compasso === 4, `compasso ${r.compasso}/4`);
  const compasso = (60 / caso.bpm) * 4;
  const erroUm = Math.abs(((r.primeiroTempo - caso.anacruse) / compasso) - Math.round((r.primeiroTempo - caso.anacruse) / compasso)) * compasso;
  conferir(erroUm < 0.03, `"1" do compasso em ${r.primeiroTempo.toFixed(3)} s (certo: ${caso.anacruse} + n compassos; erro ${(erroUm * 1000).toFixed(0)} ms)`);
  conferir(r.tom.nome === 'G', `tom ${r.tom.nome} (certo: G)`);
  const achou = r.partes.map((p) => `${NOMES_PARTES[p.nome]}${p.numero ? ` ${p.numero}` : ''}@${p.inicio.toFixed(1)}`);
  const certo = m.verdade.map((p) => `${NOMES_PARTES[p.nome]}@${p.inicio.toFixed(1)}`);
  console.log('   achou:', achou.join(' | '));
  console.log('   certo:', certo.join(' | '));
  let acertos = 0;
  for (const v of m.verdade.slice(1)) {
    const p = r.partes.find((x) => Math.abs(x.inicio - v.inicio) < compasso * 0.5);
    if (p && p.nome === v.nome) acertos++;
  }
  conferir(acertos >= m.verdade.length - 3, `partes: ${acertos} de ${m.verdade.length - 1} divisões com início e nome certos`);
}
// Música instrumental: a faixa de voz só tem vazamento (como sai da separação).
{
  const m = gerarMusica({ bpm: 120, anacruse: 0.015 });
  const { faixas, taxa } = m;
  const n = faixas.voz.length;
  for (let i = 0; i < n; i++) faixas.voz[i] = 0.01 * (faixas.guitarra[i] + faixas.piano[i]);
  const mix = new Float32Array(n), harmonico = new Float32Array(n);
  for (const [nome, f] of Object.entries(faixas)) for (let i = 0; i < n; i++) { mix[i] += f[i]; if (nome !== 'bateria') harmonico[i] += f[i]; }
  const energias = Object.fromEntries(Object.entries(faixas).map(([k, v]) => [k, rms(v, taxa)]));
  const r = analisar({ mix, harmonico, baixo: faixas.baixo, energias, taxa });
  const nomes = r.partes.map((p) => p.nome);
  console.log('\n== Instrumental (voz só com vazamento)\n   achou:', r.partes.map((p) => `${NOMES_PARTES[p.nome]}${p.numero ? ` ${p.numero}` : ''}@${p.inicio.toFixed(1)}`).join(' | '));
  conferir(!nomes.some((x) => ['verso', 'refrao', 'pre-refrao', 'ponte'].includes(x)), 'nenhuma parte cantada numa música sem voz');
  conferir(nomes[0] === 'intro' && (nomes.length < 2 || nomes.at(-1) === 'final'), 'começa com Intro e termina com Final');
  conferir(nomes.filter((x) => x === 'final').length <= 1, 'só um Final');
}
// Limpeza das partes (caso real "Come Around": Final em 2:52 e de novo em 3:02, só o silêncio do fim)
{
  const { arrumarPartes } = await import('../js/analise-core.js');
  const P = (inicio, nome) => ({ inicio, nome, numero: null, pular: false });
  const r1 = arrumarPartes([P(0, 'intro'), P(20.7, 'verso'), P(150.5, 'refrao'), P(172.1, 'final'), P(182, 'final')], 185, 1.97);
  conferir(r1.filter((p) => p.nome === 'final').length === 1 && r1.at(-1).inicio === 172.1, 'Final repetido no fim vira um só');
  const r2 = arrumarPartes([P(0, 'intro'), P(10, 'verso'), P(40, 'refrao'), P(55, 'refrao'), P(70, 'verso'), P(71.5, 'ponte'), P(90, 'final')], 100, 2);
  conferir(r2.length === 6 && !r2.some((p) => p.inicio === 70) && r2.some((p) => p.inicio === 71.5), 'parte com menos de 2 compassos junta com a anterior; refrão repetido continua');
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
