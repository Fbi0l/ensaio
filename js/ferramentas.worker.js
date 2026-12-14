// Worker das ferramentas de VS: análise (BPM, tom, partes), mudar o tom e montar a VS.
// Tudo no aparelho; nada sai do navegador.
import { analisar, QUADRO_ENERGIA } from './analise-core.js';
import { monoReduzido, wavInt16, canalFloat, wavCabecalho, resumoInt16 } from './dsp.js';
import { transporWav } from './transpor-core.js';
import { montarVS } from './vs-core.js';
import { criarZip } from './zip.js';

const avisar = (id, dados) => postMessage({ id, tipo: 'progresso', ...dados });

async function fazerAnalise(id, { faixas }) {
  let mix = null, harmonico = null, baixo = null, taxa = 22050;
  const energias = {};
  const nomes = Object.keys(faixas);
  for (const [i, nome] of nomes.entries()) {
    avisar(id, { fase: 'lendo', feito: i, total: nomes.length });
    const r = monoReduzido(await faixas[nome].arrayBuffer());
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
  return analisar({ mix, harmonico, baixo, energias, taxa }, (fase) => avisar(id, { fase }));
}

async function fazerTranspor(id, { blob, semitons }) {
  return new Blob([transporWav(await blob.arrayBuffer(), semitons, { wavInt16, canalFloat, wavCabecalho })], { type: 'audio/wav' });
}

async function fazerVS(id, dados) {
  const faixas = {};
  for (const [nome, blob] of Object.entries(dados.faixas)) faixas[nome] = await blob.arrayBuffer();
  const arquivos = montarVS({ ...dados, faixas }, (m) => avisar(id, m));
  avisar(id, { fase: 'zip' });
  return criarZip(arquivos);
}

async function fazerPicos(id, { blob, colunas }) {
  const { pcm, canais } = wavInt16(await blob.arrayBuffer());
  return resumoInt16(pcm, canais, colunas).picos;
}

const ACOES = { analisar: fazerAnalise, transpor: fazerTranspor, vs: fazerVS, picos: fazerPicos };

onmessage = async (ev) => {
  const { id, acao, dados } = ev.data;
  try {
    const resultado = await ACOES[acao](id, dados);
    postMessage({ id, tipo: 'pronto', resultado });
  } catch (e) {
    postMessage({ id, tipo: 'erro', mensagem: e?.message || String(e) });
  }
};
