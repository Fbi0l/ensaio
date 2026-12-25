// Worker das ferramentas de VS: análise (BPM, tom, partes), mudar o tom e montar a VS.
// Tudo no aparelho; nada sai do navegador.
import { analisar, QUADRO_ENERGIA } from './analise-core.js';
import { monoReduzido, wavInt16, canalFloat, wavCabecalho, resumoInt16, wavBytes } from './dsp.js';
import { lerAudio, codificarOpus } from './opus.js';
import { transporWav } from './transpor-core.js';
import { montarVS } from './vs-core.js';
import { criarZip } from './zip.js';
import { gerarClick, gerarGuia } from './click-core.js';

const COLUNAS_PICOS = 3000;
const avisar = (id, dados) => postMessage({ id, tipo: 'progresso', ...dados });

async function fazerAnalise(id, { faixas }) {
  let mix = null, harmonico = null, baixo = null, taxa = 22050;
  const energias = {};
  const picos = {}; // a faixa já está aberta: aproveita para a onda detalhada da tela
  const nomes = Object.keys(faixas);
  for (const [i, nome] of nomes.entries()) {
    avisar(id, { fase: 'lendo', feito: i, total: nomes.length });
    const lida = await lerAudio(faixas[nome]);
    picos[nome] = resumoInt16(lida.pcm, lida.canais, COLUNAS_PICOS).picos;
    const r = monoReduzido(lida);
    taxa = r.taxa;
    const x = r.mono;
    if (!mix) { mix = new Float32Array(x.length); harmonico = new Float32Array(x.length); }
    const n = Math.min(mix.length, x.length);
    for (let k = 0; k < n; k++) { mix[k] += x[k]; if (nome !== 'bateria') harmonico[k] += x[k]; }
    if (nome === 'baixo') baixo = x;
    const passo = Math.round(QUADRO_ENERGIA * taxa);
    const e = new Float32Array(Math.ceil(x.length / passo));
    for (let q = 0; q < e.length; q++) {
      let s = 0;
      const fim = Math.min(x.length, (q + 1) * passo);
      for (let k = q * passo; k < fim; k++) s += x[k] * x[k];
      e[q] = Math.sqrt(s / passo);
    }
    energias[nome] = e;
  }
  return { analise: analisar({ mix, harmonico, baixo, energias, taxa }, (fase) => avisar(id, { fase })), picos };
}

async function fazerTranspor(id, { blob, semitons }) {
  return new Blob([transporWav(await lerAudio(blob), semitons, { wavInt16, canalFloat, wavCabecalho })], { type: 'audio/wav' });
}

async function fazerVS(id, dados) {
  const faixas = {};
  for (const [nome, blob] of Object.entries(dados.faixas)) faixas[nome] = await lerAudio(blob);
  const arquivos = montarVS({ ...dados, faixas }, (m) => avisar(id, m));
  avisar(id, { fase: 'zip' });
  return criarZip(arquivos);
}

/** Faixas inteiras de click e de guia (na tela, travavam a página por instantes). */
const fazerClick = (id, { grade, duracao, op, taxa }) => new Blob([wavBytes([gerarClick(grade, duracao, op, taxa)], taxa)], { type: 'audio/wav' });
const fazerGuia = (id, { grade, duracao, partes, palavras, taxa }) => new Blob([wavBytes([gerarGuia(grade, duracao, partes, palavras, taxa)], taxa)], { type: 'audio/wav' });

async function fazerPicos(id, { blob }) {
  const { pcm, canais } = await lerAudio(blob);
  return resumoInt16(pcm, canais, COLUNAS_PICOS).picos;
}

/** Faixa em WAV (para baixar), venha de WAV ou de Opus. */
async function fazerWav(id, { blob }) {
  const f = await lerAudio(blob);
  if (blob.type === 'audio/wav' || f.pcm.byteOffset === 44) return blob;
  return new Blob([wavCabecalho(f.n, f.canais, f.taxa), f.pcm], { type: 'audio/wav' });
}

/** Faixa WAV → Opus/Ogg (~10x menor), para compactar músicas antigas. */
async function fazerCompactar(id, { blob }) {
  const f = await lerAudio(blob);
  async function* tudo() { yield f.pcm; }
  return codificarOpus(tudo(), f.n, f.canais);
}

const ACOES = { analisar: fazerAnalise, transpor: fazerTranspor, vs: fazerVS, picos: fazerPicos, wav: fazerWav, compactar: fazerCompactar, click: fazerClick, guia: fazerGuia };

onmessage = async (ev) => {
  const { id, acao, dados } = ev.data;
  try {
    const resultado = await ACOES[acao](id, dados);
    postMessage({ id, tipo: 'pronto', resultado });
  } catch (e) {
    postMessage({ id, tipo: 'erro', mensagem: e?.message || String(e) });
  }
};
