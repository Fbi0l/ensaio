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
 * @param op.aoFechar (bloco, inicio, partes) => Promise|void — trecho pronto: uma Int16Array
 *   estéreo intercalada por faixa (ordem de FAIXAS), começando na amostra `inicio`
 * @param op.deBloco continua de um bloco (os anteriores já foram entregues antes)
 * @param op.aoProgredir (feito, total) => void
 *
 * Memória: guarda só uma janela que vai "rolando"; cada trecho que nenhum bloco
 * futuro toca sai pronto em 16 bits pelo aoFechar (e pode ir para o disco).
 * Para continuar do bloco k, o bloco k−1 é refeito só para remontar a sobreposição.
 */
export async function separar(rodarModelo, esquerdo, direito, { aoFechar, deBloco = 0, aoProgredir } = {}) {
  const total = esquerdo.length;
  const janela = criarJanela(N_AMOSTRAS, SOBREPOSICAO);
  const acc = FAIXAS.map(() => [new Float32Array(N_AMOSTRAS), new Float32Array(N_AMOSTRAS)]);
  const peso = new Float32Array(N_AMOSTRAS);
  const entrada = new Float32Array(2 * N_AMOSTRAS);
  const blocos = contarBlocos(total);

  const fechar = async (b, inicio, qtd) => {
    const partes = FAIXAS.map((_, f) => {
      const out = new Int16Array(2 * qtd);
      for (let c = 0; c < 2; c++) {
        const a = acc[f][c];
        for (let i = 0, j = c; i < qtd; i++, j += 2) {
          const v = a[i] / Math.max(peso[i], 1e-8);
          out[j] = (v > 1 ? 1 : v < -1 ? -1 : v) * 0x7fff;
        }
      }
      return out;
    });
    await aoFechar(b, inicio, partes);
  };

  for (let b = Math.max(0, deBloco - 1); b < blocos; b++) {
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
    const novo = b >= deBloco; // o bloco refeito só remonta a sobreposição
    if (ultimo) {
      if (novo) await fechar(b, inicio, tam);
    } else {
      if (novo) await fechar(b, inicio, PASSO);
      for (const par of acc) for (const a of par) { a.copyWithin(0, PASSO); a.fill(0, N_AMOSTRAS - PASSO); }
      peso.copyWithin(0, PASSO);
      peso.fill(0, N_AMOSTRAS - PASSO);
    }
    if (novo && aoProgredir) aoProgredir(b + 1, blocos);
    if (ultimo) break;
  }
}
