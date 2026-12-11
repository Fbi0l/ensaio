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

/** Estica o tempo por `fator` (>1 fica mais longo). Canais compartilham os encaixes. */
export function esticar(canais, fator) {
  const n = canais[0].length;
  const ha = HS / fator;
  const nSaida = Math.ceil(n * fator) + N;
  const saida = canais.map(() => new Float32Array(nSaida));
  const w = janelaHann(N);
  // Mono para comparar, e versão reduzida para a busca grossa.
  const mono = new Float32Array(n);
  for (const c of canais) for (let i = 0; i < n; i++) mono[i] += c[i] / canais.length;
  const nd = Math.floor(n / DEC);
  const reduzido = new Float32Array(nd);
  for (let i = 0; i < nd; i++) { let s = 0; for (let k = 0; k < DEC; k++) s += mono[i * DEC + k]; reduzido[i] = s; }

  const L = N - HS; // trecho que se sobrepõe
  let anterior = 0; // posição de entrada do último pedaço usado
  const quadros = Math.floor((n - N - BUSCA) / ha);
  for (let q = 0; q <= Math.max(0, quadros); q++) {
    const ideal = Math.round(q * ha);
    let melhor = ideal;
    if (q > 0) {
      const alvo = anterior + HS; // continuação natural do pedaço anterior
      // Busca grossa
      const lo = Math.max(0, ideal - BUSCA), hi = Math.min(n - N - 1, ideal + BUSCA);
      let mv = -Infinity;
      const tdA = Math.floor(alvo / DEC), Ld = Math.floor(L / DEC);
      for (let p = lo; p <= hi; p += DEC) {
        const pd = Math.floor(p / DEC);
        let s = 0, e = 0;
        for (let i = 0; i < Ld; i += 2) { const a = reduzido[pd + i]; s += a * reduzido[tdA + i]; e += a * a; }
        const v = s / Math.sqrt(e + 1e-9);
        if (v > mv) { mv = v; melhor = p; }
      }
      // Ajuste fino
      const c0 = melhor;
      mv = -Infinity;
      for (let p = Math.max(lo, c0 - DEC); p <= Math.min(hi, c0 + DEC); p++) {
        let s = 0, e = 0;
        for (let i = 0; i < L; i += 2) { const a = mono[p + i]; s += a * mono[alvo + i]; e += a * a; }
        const v = s / Math.sqrt(e + 1e-9);
        if (v > mv) { mv = v; melhor = p; }
      }
    }
    if (melhor + N > n) break;
    const destino = q * HS;
    for (let c = 0; c < canais.length; c++) {
      const src = canais[c], dst = saida[c];
      for (let i = 0; i < N; i++) dst[destino + i] += src[melhor + i] * w[i];
    }
    anterior = melhor;
  }
  return saida;
}

// Sinc com janela de Kaiser, tabela de fases fracionárias.
const TAPS = 16, FASES = 512;
const cacheSinc = new Map();
function tabelaSinc(corte) {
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

/** Muda o tom em `semitons` mantendo duração e sincronia (mesmo número de amostras). */
export function transpor(canais, semitons) {
  const n = canais[0].length;
  if (!semitons) return canais.map((c) => new Float32Array(c));
  const razao = 2 ** (semitons / 12);
  const esticados = esticar(canais, razao);
  // O WSOLA centraliza os pedaços em N/2: compensa para manter a sincronia.
  return esticados.map((c) => reamostrar(c, razao, n));
}
