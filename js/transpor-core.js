// Mudar o tom sem mudar o andamento:
// 1) estica o áudio no tempo (WSOLA: junta pedaços sobrepostos no ponto mais parecido)
// 2) reamostra (sinc com janela), voltando à duração original com a altura nova.
// Sem dependências: roda no Web Worker e nos testes em Node.

const N = 1536;          // tamanho do pedaço (~35 ms a 44,1 kHz)
const HS = N / 2;        // salto na saída (50% de sobreposição, janela de Hann soma 1)
const BUSCA = 256;       // procura até ±5,8 ms o melhor encaixe
const DEC = 4;           // busca grossa em sinal reduzido 4x

function janelaHann(n) {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

/**
 * Onde cada pedaço da saída começa na entrada (WSOLA), decidido no mono.
 * Separado da aplicação para processar um canal por vez (menos memória).
 */
export function calcularEncaixes(mono, fator) {
  const n = mono.length;
  const ha = HS / fator;
  const nd = Math.floor(n / DEC);
  const reduzido = new Float32Array(nd);
  for (let i = 0; i < nd; i++) { let s = 0; for (let k = 0; k < DEC; k++) s += mono[i * DEC + k]; reduzido[i] = s; }
  const L = N - HS; // trecho que se sobrepõe
  const quadros = Math.max(0, Math.floor((n - N - BUSCA) / ha));
  const encaixes = new Int32Array(quadros + 1).fill(-1);
  let anterior = 0;
  for (let q = 0; q <= quadros; q++) {
    const ideal = Math.round(q * ha);
    let melhor = ideal;
    if (q > 0) {
      const alvo = anterior + HS; // continuação natural do pedaço anterior
      const lo = Math.max(0, ideal - BUSCA), hi = Math.min(n - N - 1, ideal + BUSCA);
      let mv = -Infinity;
      const tdA = Math.floor(alvo / DEC), Ld = Math.floor(L / DEC);
      for (let p = lo; p <= hi; p += DEC) { // busca grossa
        const pd = Math.floor(p / DEC);
        let s = 0, e = 0;
        for (let i = 0; i < Ld; i += 2) { const a = reduzido[pd + i]; s += a * reduzido[tdA + i]; e += a * a; }
        const v = s / Math.sqrt(e + 1e-9);
        if (v > mv) { mv = v; melhor = p; }
      }
      const c0 = melhor;
      mv = -Infinity;
      for (let p = Math.max(lo, c0 - DEC); p <= Math.min(hi, c0 + DEC); p++) { // ajuste fino
        let s = 0, e = 0;
        for (let i = 0; i < L; i += 2) { const a = mono[p + i]; s += a * mono[alvo + i]; e += a * a; }
        const v = s / Math.sqrt(e + 1e-9);
        if (v > mv) { mv = v; melhor = p; }
      }
    }
    if (melhor + N > n) break;
    encaixes[q] = melhor;
    anterior = melhor;
  }
  return encaixes;
}

/** Monta um canal esticado a partir dos encaixes. */
export function aplicarEncaixes(x, encaixes, fator) {
  const saida = new Float32Array(Math.ceil(x.length * fator) + N);
  const w = janelaHann(N);
  for (let q = 0; q < encaixes.length && encaixes[q] >= 0; q++) {
    const src = encaixes[q], dst = q * HS;
    for (let i = 0; i < N; i++) saida[dst + i] += x[src + i] * w[i];
  }
  return saida;
}

/** Estica o tempo por `fator` (>1 fica mais longo). Canais compartilham os encaixes. */
export function esticar(canais, fator) {
  const n = canais[0].length;
  const mono = new Float32Array(n);
  for (const c of canais) for (let i = 0; i < n; i++) mono[i] += c[i] / canais.length;
  const encaixes = calcularEncaixes(mono, fator);
  return canais.map((c) => aplicarEncaixes(c, encaixes, fator));
}

// Sinc com janela de Kaiser, tabela de fases fracionárias.
export const TAPS = 16, FASES = 512;
const cacheSinc = new Map();
export function tabelaSinc(corte) {
  const chave = corte.toFixed(4);
  if (cacheSinc.has(chave)) return cacheSinc.get(chave);
  const beta = 7, i0 = (x) => { let s = 1, t = 1; for (let k = 1; k < 25; k++) { t *= (x / (2 * k)) ** 2; s += t; } return s; };
  const tab = new Float32Array((FASES + 1) * TAPS);
  for (let f = 0; f <= FASES; f++) {
    const frac = f / FASES;
    let soma = 0;
    for (let k = 0; k < TAPS; k++) {
      const x = k - TAPS / 2 + 1 - frac;
      const sinc = x === 0 ? 1 : Math.sin(Math.PI * x * corte) / (Math.PI * x * corte);
      const r = x / (TAPS / 2);
      const win = Math.abs(r) >= 1 ? 0 : i0(beta * Math.sqrt(1 - r * r)) / i0(beta);
      tab[f * TAPS + k] = sinc * win;
      soma += sinc * win;
    }
    for (let k = 0; k < TAPS; k++) tab[f * TAPS + k] /= soma;
  }
  cacheSinc.set(chave, tab);
  return tab;
}

/** Lê `x` com passo `razao` (>1 sobe o tom), gerando `n` amostras. */
export function reamostrar(x, razao, n) {
  const out = new Float32Array(n);
  const tab = tabelaSinc(Math.min(1, 1 / razao) * 0.95);
  for (let i = 0; i < n; i++) {
    const pos = i * razao;
    const base = Math.floor(pos);
    const f = Math.round((pos - base) * FASES);
    const off = f * TAPS;
    let s = 0;
    const ini = base - TAPS / 2 + 1;
    if (ini >= 0 && ini + TAPS <= x.length) {
      for (let k = 0; k < TAPS; k++) s += x[ini + k] * tab[off + k];
    } else {
      for (let k = 0; k < TAPS; k++) { const p = ini + k; if (p >= 0 && p < x.length) s += x[p] * tab[off + k]; }
    }
    out[i] = s;
  }
  return out;
}

/**
 * Muda o tom de uma faixa (lida por lerAudio, ou um WAV) e devolve um WAV, um canal por vez
 * (pico de memória ≈ 3 canais em Float32 em vez de ~10).
 */
export function transporWav(entrada, semitons, { wavInt16, canalFloat, wavCabecalho }) {
  const fonte = entrada.pcm ? entrada : wavInt16(entrada); // faixa já lida (lerAudio) ou WAV
  const { pcm, canais, n, taxa } = fonte;
  const out = new Uint8Array(44 + n * canais * 2);
  out.set(wavCabecalho(n, canais, taxa));
  const destino = new Int16Array(out.buffer, 44, n * canais);
  if (!semitons) { destino.set(pcm); return out; }
  const razao = 2 ** (semitons / 12);
  let mono = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let c = 0; c < canais; c++) s += pcm[i * canais + c]; mono[i] = s / (32768 * canais); }
  const encaixes = calcularEncaixes(mono, razao);
  mono = null;
  for (let c = 0; c < canais; c++) {
    const esticado = aplicarEncaixes(canalFloat(fonte, c), encaixes, razao);
    const z = reamostrar(esticado, razao, n);
    for (let i = 0, j = c; i < n; i++, j += canais) { const v = z[i]; destino[j] = (v > 1 ? 1 : v < -1 ? -1 : v) * 0x7fff; }
  }
  return out;
}

/** Muda o tom em `semitons` mantendo duração e sincronia (mesmo número de amostras). */
export function transpor(canais, semitons) {
  const n = canais[0].length;
  if (!semitons) return canais.map((c) => new Float32Array(c));
  const razao = 2 ** (semitons / 12);
  const esticados = esticar(canais, razao);
  // O WSOLA centraliza os pedaços em N/2: compensa para manter a sincronia.
  return esticados.map((c) => reamostrar(c, razao, n));
}
