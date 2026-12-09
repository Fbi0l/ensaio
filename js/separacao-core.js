// Núcleo da separação: fatia o áudio em janelas de 7,8 s, roda o modelo
// htdemucs_6s em cada uma e junta tudo com sobreposição (overlap-add).
// Funciona no navegador (Web Worker) e no Node (testes), sem dependências.

export const TAXA = 44100;
export const N_AMOSTRAS = 343980; // 7,8 s a 44,1 kHz (janela fixa do modelo)
export const SOBREPOSICAO = Math.floor(N_AMOSTRAS / 4);
export const PASSO = N_AMOSTRAS - SOBREPOSICAO;
export const FAIXAS = ['bateria', 'baixo', 'outros', 'voz', 'guitarra', 'piano'];

function criarJanela(tamanho, sobreposicao) {
  const janela = new Float32Array(tamanho).fill(1);
  for (let i = 0; i < sobreposicao; i++) {
    const rampa = i / sobreposicao;
    janela[i] = rampa;
    janela[tamanho - 1 - i] = Math.min(janela[tamanho - 1 - i], rampa);
  }
  return janela;
}

export function contarBlocos(total) {
  return Math.max(1, Math.ceil(total / PASSO));
}

/**
 * @param {(entrada: Float32Array) => Promise<Float32Array>} rodarModelo
 *   recebe [1,2,N] achatado e devolve [1,6,2,N] achatado
 * @param {Float32Array} esquerdo canal esquerdo a 44,1 kHz
 * @param {Float32Array} direito canal direito a 44,1 kHz
 * @param {(feito:number, total:number) => void} [aoProgredir]
 * @returns {Promise<Float32Array[][]>} [faixa][canal]
 */
export async function separar(rodarModelo, esquerdo, direito, aoProgredir, deveParar) {
  const total = esquerdo.length;
  const janela = criarJanela(N_AMOSTRAS, SOBREPOSICAO);
  const saida = FAIXAS.map(() => [new Float32Array(total), new Float32Array(total)]);
  const peso = new Float32Array(total);
  const entrada = new Float32Array(2 * N_AMOSTRAS);
  const blocos = contarBlocos(total);

  for (let b = 0; b < blocos; b++) {
    if (deveParar && deveParar()) throw new Error('cancelado');
    const inicio = b * PASSO;
    const tam = Math.min(N_AMOSTRAS, total - inicio);
    if (tam <= 0) break;
    entrada.fill(0);
    entrada.set(esquerdo.subarray(inicio, inicio + tam), 0);
    entrada.set(direito.subarray(inicio, inicio + tam), N_AMOSTRAS);

    const res = await rodarModelo(entrada);

    for (let i = 0; i < tam; i++) peso[inicio + i] += janela[i];
    for (let f = 0; f < FAIXAS.length; f++) {
      for (let c = 0; c < 2; c++) {
        const base = (f * 2 + c) * N_AMOSTRAS;
        const destino = saida[f][c];
        for (let i = 0; i < tam; i++) destino[inicio + i] += res[base + i] * janela[i];
      }
    }
    if (aoProgredir) aoProgredir(b + 1, blocos);
  }

  for (let i = 0; i < total; i++) peso[i] = Math.max(peso[i], 1e-8);
  for (const faixa of saida) for (const canal of faixa) {
    for (let i = 0; i < total; i++) canal[i] /= peso[i];
  }
  return saida;
}
