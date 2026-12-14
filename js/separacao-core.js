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
    const rampa = (i + 1) / (sobreposicao + 1); // nunca zero: a 1ª e a última amostra não somem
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
 * @returns {Promise<Int16Array[]>} uma por faixa (na ordem de FAIXAS): PCM 16 bits estéreo intercalado
 *
 * Economia de memória: em vez de somar a música inteira em Float32 (12 canais),
 * guarda só uma janela que vai "rolando"; o trecho que nenhum bloco futuro toca
 * já sai pronto em 16 bits. Pico ≈ entrada + saída 16 bits (metade do Float32).
 */
export async function separar(rodarModelo, esquerdo, direito, aoProgredir, deveParar) {
  const total = esquerdo.length;
  const janela = criarJanela(N_AMOSTRAS, SOBREPOSICAO);
  const saida = FAIXAS.map(() => new Int16Array(2 * total));
  const acc = FAIXAS.map(() => [new Float32Array(N_AMOSTRAS), new Float32Array(N_AMOSTRAS)]);
  const peso = new Float32Array(N_AMOSTRAS);
  const entrada = new Float32Array(2 * N_AMOSTRAS);
  const blocos = contarBlocos(total);

  // Grava em 16 bits as `qtd` primeiras amostras da janela (posição `inicio` na música).
  const fechar = (inicio, qtd) => {
    for (let f = 0; f < FAIXAS.length; f++) {
      const out = saida[f];
      for (let c = 0; c < 2; c++) {
        const a = acc[f][c];
        for (let i = 0, j = 2 * inicio + c; i < qtd; i++, j += 2) {
          const v = a[i] / Math.max(peso[i], 1e-8);
          out[j] = (v > 1 ? 1 : v < -1 ? -1 : v) * 0x7fff;
        }
      }
    }
  };

  for (let b = 0; b < blocos; b++) {
    if (deveParar && deveParar()) throw new Error('cancelado');
    const inicio = b * PASSO;
    const tam = Math.min(N_AMOSTRAS, total - inicio);
    if (tam <= 0) break;
    entrada.fill(0);
    entrada.set(esquerdo.subarray(inicio, inicio + tam), 0);
    entrada.set(direito.subarray(inicio, inicio + tam), N_AMOSTRAS);

    const res = await rodarModelo(entrada);

    for (let i = 0; i < tam; i++) peso[i] += janela[i];
    for (let f = 0; f < FAIXAS.length; f++) {
      for (let c = 0; c < 2; c++) {
        const base = (f * 2 + c) * N_AMOSTRAS;
        const a = acc[f][c];
        for (let i = 0; i < tam; i++) a[i] += res[base + i] * janela[i];
      }
    }
    const ultimo = b === blocos - 1 || inicio + PASSO >= total;
    if (ultimo) {
      fechar(inicio, tam);
    } else {
      // O começo da janela já está completo: grava e desliza a janela.
      fechar(inicio, PASSO);
      for (const par of acc) for (const a of par) { a.copyWithin(0, PASSO); a.fill(0, N_AMOSTRAS - PASSO); }
      peso.copyWithin(0, PASSO);
      peso.fill(0, N_AMOSTRAS - PASSO);
    }
    if (aoProgredir) aoProgredir(b + 1, blocos);
    if (ultimo) break;
  }
  return saida;
}
