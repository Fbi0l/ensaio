// Análise musical feita no aparelho: andamento (BPM), grade do click,
// compasso, tom e partes da música (intro, verso, refrão...).
// Sem dependências: roda no Web Worker e nos testes em Node.
import { stft } from './dsp.js';

export const QUADRO_ENERGIA = 0.1; // segundos por ponto do envelope de energia das faixas

// ---------- Envelope de ataques ----------

/** Fluxo espectral (geral e dos graves) a ~86 quadros por segundo. */
export function envelopeAtaques(x, taxa) {
  const tam = 1024, salto = 256;
  const bins = tam / 2 + 1;
  const limGrave = Math.round((160 / taxa) * tam);
  let ant = new Float32Array(bins), atual = new Float32Array(bins);
  const geral = [], grave = [];
  stft(x, tam, salto, (q, mag) => {
    for (let k = 0; k < bins; k++) atual[k] = Math.log1p(100 * mag[k]);
    let g = 0, b = 0;
    if (q > 0) {
      for (let k = 1; k < bins; k++) {
        const d = atual[k] - ant[k];
        if (d > 0) { g += d; if (k <= limGrave) b += d; }
      }
    }
    geral.push(g); grave.push(b);
    [ant, atual] = [atual, ant];
  });
  const fps = taxa / salto;
  // Cada quadro representa o centro da janela: desloca para o tempo real do ataque.
  const atraso = Math.round(tam / 2 / salto);
  const alinhar = (x) => { const o = new Float32Array(x.length); o.set(x.subarray(0, x.length - atraso), atraso); return o; };
  return { geral: normalizar(tirarMedia(alinhar(Float32Array.from(geral)), Math.round(fps))), grave: normalizar(alinhar(Float32Array.from(grave))), fps };
}

function tirarMedia(x, raio) {
  // Remove a tendência lenta (média móvel) e mantém só os picos.
  const out = new Float32Array(x.length);
  let soma = 0;
  const pref = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) { soma += x[i]; pref[i + 1] = soma; }
  for (let i = 0; i < x.length; i++) {
    const a = Math.max(0, i - raio), b = Math.min(x.length, i + raio + 1);
    out[i] = Math.max(0, x[i] - (pref[b] - pref[a]) / (b - a));
  }
  return out;
}

function normalizar(x) {
  let m = 0;
  for (const v of x) m = Math.max(m, v);
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] /= m;
  return x;
}

function suavizar(x, sigma) {
  const r = Math.ceil(sigma * 3);
  const k = [];
  for (let i = -r; i <= r; i++) k.push(Math.exp(-0.5 * (i / sigma) ** 2));
  const out = new Float32Array(x.length);
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let j = -r; j <= r; j++) { const p = i + j; if (p >= 0 && p < x.length) s += x[p] * k[j + r]; }
    out[i] = s;
  }
  return out;
}

const valorEm = (env, pos) => {
  const i = Math.floor(pos);
  if (i < 0 || i + 1 >= env.length) return 0;
  const f = pos - i;
  return env[i] * (1 - f) + env[i + 1] * f;
};

// ---------- Andamento ----------

/** BPM aproximado por autocorrelação com preferência por 70–160 BPM. */
export function estimarBpm(env, fps) {
  const n = env.length;
  let media = 0;
  for (const v of env) media += v;
  media /= n;
  const x = Float32Array.from(env, (v) => v - media);
  const ac = (lag) => {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += x[i] * x[i + lag];
    return s / (n - lag);
  };
  const lagMin = Math.floor((fps * 60) / 200), lagMax = Math.ceil((fps * 60) / 55);
  const acs = new Float64Array(lagMax * 2 + 2);
  for (let l = lagMin; l <= Math.min(lagMax * 2, n - 1); l++) acs[l] = ac(l);
  let melhor = 0, lagBom = lagMin;
  for (let l = lagMin; l <= lagMax; l++) {
    const bpm = (fps * 60) / l;
    const peso = Math.exp(-0.5 * (Math.log2(bpm / 100) / 0.9) ** 2);
    const v = (acs[l] + 0.25 * (acs[2 * l] || 0)) * peso;
    if (v > melhor) { melhor = v; lagBom = l; }
  }
  // Interpolação parabólica para sair do quadro inteiro.
  const a = acs[lagBom - 1], b = acs[lagBom], c = acs[lagBom + 1];
  const d = a - 2 * b + c;
  const lag = d < 0 ? lagBom + (0.5 * (a - c)) / d : lagBom;
  return (fps * 60) / lag;
}

/**
 * Grade fixa do click (estilo multitrack: andamento constante).
 * Procura o período e a fase que mais coincidem com os ataques.
 */
export function ajustarGrade(env, fps, bpmInicial, { arredondar = true } = {}) {
  const e = suavizar(env, 1.2);
  const nota = (P, fase) => {
    let s = 0, k = 0;
    for (let t = fase; t * fps < e.length - 1; t += P, k++) s += valorEm(e, t * fps);
    return k ? s / k : 0;
  };
  const melhorFase = (P) => {
    let mf = 0, mv = -1;
    for (let f = 0; f < P; f += 0.004) { const v = nota(P, f); if (v > mv) { mv = v; mf = f; } }
    for (let f = mf - 0.004; f <= mf + 0.004; f += 0.0005) { const v = nota(P, f); if (v > mv) { mv = v; mf = f; } }
    return { fase: mf, valor: mv };
  };
  const P0 = 60 / bpmInicial;
  let melhor = { P: P0, ...melhorFase(P0) };
  for (let P = P0 * 0.985; P <= P0 * 1.015; P += P0 * 0.0015) {
    const r = melhorFase(P);
    if (r.valor > melhor.valor) melhor = { P, ...r };
  }
  for (let P = melhor.P - P0 * 0.0015; P <= melhor.P + P0 * 0.0015; P += P0 * 0.0002) {
    const r = melhorFase(P);
    if (r.valor > melhor.valor) melhor = { P, ...r };
  }
  let bpm = 60 / melhor.P;
  if (arredondar && Math.abs(bpm - Math.round(bpm)) < 0.3) {
    bpm = Math.round(bpm);
    melhor = { P: 60 / bpm, ...melhorFase(60 / bpm) };
  }
  return { bpm: Math.round(bpm * 100) / 100, periodo: 60 / bpm, fase: melhor.fase, confianca: melhor.valor };
}

// ---------- Cromagrama (notas) ----------

/** 12 classes de altura por quadro (~93 ms), só com os picos do espectro. */
export function cromagrama(x, taxa, { fMin = 55, fMax = 2000 } = {}) {
  const tam = 4096, salto = 2048;
  const bins = tam / 2 + 1;
  const kMin = Math.max(2, Math.floor((fMin * tam) / taxa)), kMax = Math.min(bins - 2, Math.ceil((fMax * tam) / taxa));
  const quadros = [];
  stft(x, tam, salto, (_, mag) => {
    const c = new Float32Array(12);
    let maior = 0;
    for (let k = kMin; k <= kMax; k++) if (mag[k] > maior) maior = mag[k];
    if (maior > 1e-4) {
      for (let k = kMin; k <= kMax; k++) {
        const v = mag[k];
        if (v < maior * 0.05 || v < mag[k - 1] || v < mag[k + 1]) continue;
        // Frequência refinada pelo pico parabólico.
        const a = Math.log(mag[k - 1] + 1e-9), b = Math.log(v + 1e-9), d = Math.log(mag[k + 1] + 1e-9);
        const desvio = 0.5 * (a - d) / (a - 2 * b + d || 1);
        const f = ((k + desvio) * taxa) / tam;
        const midi = 69 + 12 * Math.log2(f / 440);
        c[((Math.round(midi) % 12) + 12) % 12] += Math.sqrt(v);
      }
    }
    quadros.push(c);
  });
  return { quadros, qps: taxa / salto };
}

// Perfis de Krumhansl-Kessler.
const MAIOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
const MENOR = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

function correlacao(a, b) {
  const ma = a.reduce((s, v) => s + v, 0) / 12, mb = b.reduce((s, v) => s + v, 0) / 12;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < 12; i++) { num += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; }
  return num / Math.sqrt(da * db || 1);
}

/** Tom da música: { tonica: 0-11, menor: bool, nome: 'G' | 'Em' }. */
export function detectarTom(quadros, graves = []) {
  const total = new Float32Array(12);
  const somar = (q, peso) => {
    let m = 0;
    for (const v of q) m = Math.max(m, v);
    if (m > 0) for (let i = 0; i < 12; i++) total[i] += (peso * q[i]) / m;
  };
  for (const q of graves) somar(q, 1.5);
  for (const q of quadros) {
    // Normaliza cada quadro para trechos fortes não dominarem.
    let m = 0;
    for (const v of q) m = Math.max(m, v);
    if (m > 0) for (let i = 0; i < 12; i++) total[i] += q[i] / m;
  }
  let melhor = { v: -2, tonica: 0, menor: false };
  for (let t = 0; t < 12; t++) {
    const rot = Array.from({ length: 12 }, (_, i) => total[(i + t) % 12]);
    const vM = correlacao(rot, MAIOR), vm = correlacao(rot, MENOR);
    if (vM > melhor.v) melhor = { v: vM, tonica: t, menor: false };
    if (vm > melhor.v) melhor = { v: vm, tonica: t, menor: true };
  }
  return { tonica: melhor.tonica, menor: melhor.menor, nome: nomeTom(melhor.tonica, melhor.menor) };
}

/** "4/4", "3/4"… e 6 tempos como "6/8". */
export const nomeCompasso = (c) => (c === 6 ? '6/8' : `${c}/4`);

export function nomeTom(tonica, menor, semitons = 0) {
  const t = (((tonica + semitons) % 12) + 12) % 12;
  if (menor) return `${['C', 'C#', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'][t]}m`;
  return ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'][t];
}

// ---------- Compasso ----------

function mediaEntre(quadros, qps, a, b) {
  const out = new Float32Array(12);
  const i0 = Math.max(0, Math.floor(a * qps)), i1 = Math.min(quadros.length, Math.max(i0 + 1, Math.ceil(b * qps)));
  for (let i = i0; i < i1; i++) for (let k = 0; k < 12; k++) out[k] += quadros[i][k];
  return out;
}

function cosseno(a, b) {
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < a.length; i++) { num += a[i] * b[i]; da += a[i] * a[i]; db += b[i] * b[i]; }
  return num / Math.sqrt(da * db || 1);
}

const zscore = (x) => {
  const m = x.reduce((s, v) => s + v, 0) / x.length;
  const d = Math.sqrt(x.reduce((s, v) => s + (v - m) ** 2, 0) / x.length) || 1;
  return x.map((v) => (v - m) / d);
};

/**
 * Compasso (3 ou 4 tempos) e qual tempo é o "1".
 * Usa graves (bumbo/baixo) e mudança de acorde, que caem no 1.
 */
export function detectarCompasso({ grave, fps }, croma, periodo, fase, duracao) {
  const batidas = [];
  for (let t = fase; t < duracao; t += periodo) batidas.push(t);
  if (batidas.length < 16) return { compasso: 4, primeiroTempo: fase };
  const g = suavizar(grave, 1.5);
  const forcaGrave = zscore(batidas.map((t) => valorEm(g, t * fps)));
  const acordes = batidas.map((t) => mediaEntre(croma.quadros, croma.qps, t, t + periodo));
  const mudanca = zscore(acordes.map((c, i) => (i ? 1 - cosseno(c, acordes[i - 1]) : 0)));
  const sinal = forcaGrave.map((v, i) => v + mudanca[i]);
  let melhor = { v: -Infinity, m: 4, o: 0 };
  for (const m of [4, 3]) {
    for (let o = 0; o < m; o++) {
      let um = 0, nu = 0, outros = 0, no = 0;
      sinal.forEach((v, i) => { if ((i - o) % m === 0) { um += v; nu++; } else { outros += v; no++; } });
      const v = (um / nu - outros / no) * (m === 4 ? 1.15 : 1);
      if (v > melhor.v) melhor = { v, m, o };
    }
  }
  return { compasso: melhor.m, primeiroTempo: batidas[melhor.o] };
}

// ---------- Partes da música ----------

export const NOMES_PARTES = {
  intro: 'Intro', verso: 'Verso', 'pre-refrao': 'Pré-refrão', refrao: 'Refrão', ponte: 'Ponte',
  solo: 'Solo', instrumental: 'Instrumental', interludio: 'Interlúdio', volta: 'Volta', tag: 'Tag', final: 'Final',
};

/** Início dos compassos (pode começar antes do "1" detectado, com anacruse). */
export function compassos(primeiroTempo, periodo, compasso, duracao) {
  const dur = periodo * compasso;
  const out = [];
  let t = primeiroTempo - Math.floor(primeiroTempo / dur) * dur;
  if (t > 0.05) out.push(0);
  for (; t < duracao - dur * 0.5; t += dur) out.push(t);
  return out;
}

/**
 * Divide a música em partes e dá nome a elas.
 * @param energias { voz: Float32Array, ... } RMS por QUADRO_ENERGIA segundos
 */
export function detectarPartes({ croma, energias, inicios, duracao, compasso }) {
  const nb = inicios.length;
  if (nb < 8) return [{ inicio: 0, nome: 'intro', numero: null, pular: false }];
  const fimDe = (b) => (b + 1 < nb ? inicios[b + 1] : duracao);

  // Notas por compasso
  const notas = inicios.map((a, b) => {
    const c = mediaEntre(croma.quadros, croma.qps, a, fimDe(b));
    const media = c.reduce((x, y) => x + y, 0) / 12;
    return c.map((v) => v - media);
  });
  // Energia de cada faixa por compasso (log)
  const nomesFaixas = Object.keys(energias);
  const energiaCompasso = (nome, b) => {
    const e = energias[nome];
    const i0 = Math.floor(inicios[b] / QUADRO_ENERGIA), i1 = Math.max(i0 + 1, Math.floor(fimDe(b) / QUADRO_ENERGIA));
    let s = 0, k = 0;
    for (let i = i0; i < i1 && i < e.length; i++) { s += e[i] * e[i]; k++; }
    return Math.sqrt(s / (k || 1));
  };
  const bruta = inicios.map((_, b) => nomesFaixas.map((n) => energiaCompasso(n, b)));
  const p90 = nomesFaixas.map((_, k) => {
    const vals = bruta.map((linha) => linha[k]).sort((a, b) => a - b);
    return vals[Math.floor(vals.length * 0.9)] || 0;
  });
  // Faixa quase vazia (ex.: voz numa música instrumental) não pode ser comparada só com ela mesma:
  // a referência mínima é 5% da faixa mais forte, senão resto de separação vira "tem voz".
  const piso = Math.max(...p90) * 0.05 || 1e-6;
  const ener = bruta.map((linha) => linha.map((e, k) => Math.log10(1e-3 + e / Math.max(p90[k], piso))));
  const iVoz = nomesFaixas.indexOf('voz');

  // Matrizes de semelhança: notas (com contexto de 2 compassos) e instrumentação.
  const ctx = notas.map((c, b) => [...c, ...(notas[b + 1] || c)]);
  const SE = Array.from({ length: nb }, () => new Float32Array(nb));
  const SN = Array.from({ length: nb }, () => new Float32Array(nb));
  for (let i = 0; i < nb; i++) {
    for (let j = i; j < nb; j++) {
      const sn = cosseno(ctx[i], ctx[j]);
      let d = 0;
      for (let k = 0; k < ener[i].length; k++) d += (ener[i][k] - ener[j][k]) ** 2;
      SN[i][j] = SN[j][i] = sn;
      SE[i][j] = SE[j][i] = Math.exp(-d / 1.5);
    }
  }

  // Novidade 1 (instrumentação): kernel "tabuleiro" de 4 compassos na energia das faixas.
  const L = 4;
  const novE = new Float32Array(nb);
  for (let b = 1; b < nb; b++) {
    let s = 0, peso = 0;
    for (let i = -L; i < L; i++) {
      for (let j = -L; j < L; j++) {
        const x = b + i, y = b + j;
        if (x < 0 || y < 0 || x >= nb || y >= nb) continue;
        const w = Math.exp(-((((i + 0.5) / L) ** 2) + (((j + 0.5) / L) ** 2)));
        s += ((i < 0) === (j < 0) ? 1 : -1) * w * SE[x][y]; peso += w;
      }
    }
    novE[b] = Math.max(0, peso ? s / peso : 0);
  }
  // Novidade 2 (repetição): onde começam/terminam trechos que se repetem
  // (structure features: recorrência por vizinhos mais próximos + matriz de atraso).
  const k = Math.max(3, Math.round(nb * 0.12));
  const vizinhos = SN.map((linha, i) => new Set([...linha.keys()].filter((j) => Math.abs(i - j) > 1).sort((x, y) => linha[y] - linha[x]).slice(0, k)));
  const atraso = Array.from({ length: nb }, (_, i) => Float32Array.from({ length: nb }, (_, l) => {
    const j = (i + l) % nb;
    return vizinhos[i].has(j) && vizinhos[j].has(i) ? 1 : 0;
  }));
  const suave = atraso.map((_, i) => {
    const out = new Float32Array(nb);
    for (let d = -2; d <= 2; d++) {
      const linha = atraso[i + d];
      if (!linha) continue;
      const w = Math.exp(-0.5 * d * d);
      for (let l = 0; l < nb; l++) out[l] += w * linha[l];
    }
    return out;
  });
  const novS = new Float32Array(nb);
  for (let b = 1; b < nb; b++) { let s = 0; for (let l = 0; l < nb; l++) s += (suave[b][l] - suave[b - 1][l]) ** 2; novS[b] = s; }
  const maxE = Math.max(...novE) || 1, maxS = Math.max(...novS) || 1;
  const novidade = novE.map((v, b) => v / maxE + novS[b] / maxS);
  // Entrada/saída da voz é um divisor forte de partes.
  for (let b = 1; b < nb; b++) novidade[b] += 0.3 * Math.min(1, Math.abs(ener[b][iVoz] - ener[b - 1][iVoz]));

  // Picos, preferindo frases de 4 e 8 compassos a partir do primeiro "1".
  const base = inicios[0] === 0 && nb > 1 && inicios[1] - inicios[0] < (inicios[2] - inicios[1]) * 0.9 ? 1 : 0;
  const pontuada = novidade.map((v, b) => v * ((b - base) % 4 === 0 ? 1.25 : (b - base) % 2 === 0 ? 1 : 0.7));
  const vals = [...pontuada].slice(1).sort((a, b) => a - b);
  const limiar = Math.max(0.15, vals[Math.floor(vals.length * 0.6)] || 0);
  const candidatos = [];
  for (let b = 2; b < nb - 1; b++) {
    let maximo = true;
    for (let d = -2; d <= 2; d++) if (d && pontuada[b + d] > pontuada[b]) maximo = false;
    if (maximo && pontuada[b] > limiar) candidatos.push(b);
  }
  // No máximo uma divisão a cada 4 compassos (fica a mais forte).
  candidatos.sort((a, b) => pontuada[b] - pontuada[a]);
  const fronteiras = [0];
  for (const b of candidatos) if (fronteiras.every((f) => Math.abs(f - b) >= 4)) fronteiras.push(b);
  fronteiras.sort((a, b) => a - b);

  // Segmentos e agrupamento pelas notas (repetição = mesma parte).
  let segs = fronteiras.map((b, i) => ({ ini: b, fim: fronteiras[i + 1] ?? nb }));
  const parecido = (a, b) => {
    const n = Math.min(a.fim - a.ini, b.fim - b.ini);
    let s = 0;
    for (let t = 0; t < n; t++) s += SN[a.ini + t][b.ini + t];
    return s / n;
  };
  const vozDe = (s) => {
    let v = 0, total = 0, rel = 0;
    for (let b = s.ini; b < s.fim; b++) {
      rel += ener[b][iVoz];
      v += bruta[b][iVoz];
      total += bruta[b].reduce((x, y) => x + y, 0);
    }
    // Tem voz se ela é forte para a própria faixa E pesa na mistura (não é só vazamento).
    return rel / (s.fim - s.ini) > -0.9 && v > 0.08 * total;
  };
  const forcaDe = (s) => {
    let v = 0;
    for (let b = s.ini; b < s.fim; b++) v += ener[b].reduce((x, y) => x + y, 0);
    return v / (s.fim - s.ini);
  };
  segs.forEach((s) => { s.voz = vozDe(s); s.forca = forcaDe(s); });
  let grupo = 0;
  for (let i = 0; i < segs.length; i++) {
    if (segs[i].grupo != null) continue;
    segs[i].grupo = grupo;
    for (let j = i + 1; j < segs.length; j++) {
      if (segs[j].grupo == null && segs[j].voz === segs[i].voz && parecido(segs[i], segs[j]) > 0.75) segs[j].grupo = grupo;
    }
    grupo++;
  }
  // Partes vizinhas iguais viram uma só.
  segs = segs.reduce((acc, s) => {
    const ult = acc[acc.length - 1];
    if (ult && ult.grupo === s.grupo && ult.fim - ult.ini + s.fim - s.ini <= 16) { ult.fim = s.fim; } else acc.push({ ...s });
    return acc;
  }, []);

  // Nomes
  const grupos = new Map();
  segs.forEach((s, i) => { if (!grupos.has(s.grupo)) grupos.set(s.grupo, []); grupos.get(s.grupo).push(i); });
  const vocais = [...grupos.entries()].filter(([, idx]) => segs[idx[0]].voz);
  const forcaGrupo = (idx) => idx.reduce((s, i) => s + segs[i].forca, 0) / idx.length;
  const repetidos = vocais.filter(([, idx]) => idx.length >= 2);
  const refrao = (repetidos.length ? repetidos : vocais).sort((a, b) => forcaGrupo(b[1]) - forcaGrupo(a[1]))[0]?.[0];
  const verso = vocais.filter(([g]) => g !== refrao).sort((a, b) => a[1][0] - b[1][0])[0]?.[0];
  const nomeGrupo = new Map();
  if (refrao != null) nomeGrupo.set(refrao, 'refrao');
  if (verso != null) nomeGrupo.set(verso, 'verso');
  for (const [g, idx] of vocais) {
    if (nomeGrupo.has(g)) continue;
    const antesDoRefrao = idx.filter((i) => segs[i + 1]?.grupo === refrao).length;
    const curto = idx.every((i) => segs[i].fim - segs[i].ini <= 8);
    const primeiroRefrao = refrao != null ? segs[grupos.get(refrao)[0]].ini : nb;
    const pre = antesDoRefrao >= Math.ceil(idx.length / 2) && curto && (idx.length >= 2 || segs[idx[0]].ini < primeiroRefrao);
    nomeGrupo.set(g, pre ? 'pre-refrao' : 'ponte');
  }
  const ultimaVoz = segs.reduce((u, s, i) => (s.voz ? i : u), -1);
  const primeiraVoz = segs.findIndex((s) => s.voz);
  const partes = segs.map((s, i) => {
    let nome = nomeGrupo.get(s.grupo);
    if (!s.voz) {
      const semVoz = primeiraVoz === -1;
      if (semVoz ? i === 0 : i < primeiraVoz) nome = 'intro';
      else if (semVoz ? i === segs.length - 1 : i > ultimaVoz) nome = 'final';
      else nome = !semVoz && s.fim - s.ini <= 8 ? 'interludio' : 'instrumental';
    }
    return { inicio: Math.round(inicios[s.ini] * 1000) / 1000, nome, numero: null, pular: false };
  });
  // Partes que não são a primeira na lista começam com intro quando faltar.
  if (partes[0].nome !== 'intro' && partes.length > 1 && !segs[0].voz) partes[0].nome = 'intro';
  partes[0].inicio = 0;
  const durCompasso = nb > 2 ? (inicios[nb - 1] - inicios[1]) / (nb - 2) : 2;
  return numerarPartes(arrumarPartes(partes, duracao, durCompasso));
}

/**
 * Limpeza final: parte com menos de 2 compassos (ex.: o silêncio do fim) junta com a
 * anterior, e partes sem voz vizinhas de mesmo nome (Final + Final) viram uma só.
 * Refrão repetido em seguida continua separado: a guia avisa cada repetição.
 */
export function arrumarPartes(partes, duracao, durCompasso) {
  const SEM_VOZ = ['intro', 'final', 'instrumental', 'interludio'];
  const out = [];
  partes.forEach((p, i) => {
    const fim = partes[i + 1]?.inicio ?? duracao;
    const ant = out[out.length - 1];
    if (ant && (fim - p.inicio < durCompasso * 2 - 0.05 || (SEM_VOZ.includes(p.nome) && ant.nome === p.nome))) return;
    out.push(p);
  });
  return out;
}

/** Verso 1, Verso 2… (só quando o nome se repete e não é refrão). */
export function numerarPartes(partes) {
  const conta = {};
  for (const p of partes) conta[p.nome] = (conta[p.nome] || 0) + 1;
  const vistos = {};
  for (const p of partes) {
    vistos[p.nome] = (vistos[p.nome] || 0) + 1;
    p.numero = conta[p.nome] > 1 && ['verso', 'ponte', 'instrumental', 'interludio', 'solo', 'pre-refrao'].includes(p.nome) ? vistos[p.nome] : null;
  }
  return partes;
}

// ---------- Tudo junto ----------

/**
 * @param mix Float32Array mono (soma das faixas)
 * @param harmonico Float32Array mono (tudo menos bateria)
 * @param energias { voz, guitarra, ... } envelopes de RMS
 */
export function analisar({ mix, harmonico, baixo, energias, taxa }, aoAvisar = () => {}) {
  const duracao = mix.length / taxa;
  aoAvisar('andamento');
  const ataques = envelopeAtaques(mix, taxa);
  const bpm0 = estimarBpm(ataques.geral, ataques.fps);
  const grade = ajustarGrade(ataques.geral, ataques.fps, bpm0);
  aoAvisar('tom');
  const croma = cromagrama(harmonico, taxa);
  const tom = detectarTom(croma.quadros, baixo ? cromagrama(baixo, taxa, { fMin: 30, fMax: 250 }).quadros : []);
  aoAvisar('compasso');
  const { compasso, primeiroTempo } = detectarCompasso(ataques, croma, grade.periodo, grade.fase, duracao);
  aoAvisar('partes');
  const inicios = compassos(primeiroTempo, grade.periodo, compasso, duracao);
  const partes = detectarPartes({ croma, energias, inicios, duracao, compasso });
  return { versao: 1, bpm: grade.bpm, compasso, primeiroTempo: Math.round(primeiroTempo * 10000) / 10000, tom, partes, confianca: grade.confianca };
}
