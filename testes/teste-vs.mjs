// Teste da VS: monta o ZIP com faixas, click, guia e L/R a partir da música sintética.
// Uso: node testes/teste-vs.mjs  (precisa do ffmpeg para ler as palavras da guia)
import { execFileSync } from 'node:child_process';
import { readdirSync, writeFileSync } from 'node:fs';
import { gerarMusica } from './musica-sintetica.mjs';
import { wavBytes } from '../js/dsp.js';
import { montarVS } from '../js/vs-core.js';
import { criarZip } from '../js/zip.js';

const taxa = 44100;
const m = gerarMusica({ bpm: 120, taxa, anacruse: 0.5 });
const faixas = Object.fromEntries(Object.entries(m.faixas).map(([k, v]) => [k, wavBytes([v, v], taxa).buffer]));
const dir = new URL('../audio/guia/masculina/', import.meta.url).pathname;
const palavras = {};
for (const f of readdirSync(dir)) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-i', dir + f, '-f', 'f32le', '-ac', '1', '-ar', '44100', '-']);
  palavras[f.replace('.mp3', '')] = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
}
const partes = m.verdade.map((p, i) => ({ inicio: i ? p.inicio : 0, nome: p.nome, numero: null, pular: p.nome === 'ponte' }));
const grade = { bpm: 120, compasso: 4, primeiroTempo: 0.5 };
const t0 = performance.now();
const arquivos = montarVS({ faixas, volumes: { voz: 0 }, grade, partes, duracao: m.duracao, palavras,
  op: { separadas: true, click: true, guia: true, lr: true, contagem: true, pular: true, som: 'classico', acento: true, titulo: 'Teste', tom: 'G' } });
const zip = criarZip(arquivos);
writeFileSync('/tmp/vs-teste.zip', Buffer.from(await zip.arrayBuffer()));
console.log(`ZIP com ${arquivos.length} arquivos, ${(zip.size / 1e6).toFixed(1)} MB, ${(performance.now() - t0).toFixed(0)} ms`);
