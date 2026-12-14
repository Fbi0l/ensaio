// Click e guia falada gerados como faixas de áudio (mono, 44,1 kHz), alinhados
// à grade da música. Também monta a "linha tocada" quando há partes puladas.
// Sem dependências: roda no navegador, nos workers e nos testes em Node.

export const SONS_CLICK = { classico: 'Clássico', woodblock: 'Woodblock', cowbell: 'Cowbell', digital: 'Digital' };

/** Amostras curtas de cada som: acento (tempo 1), tempo e subdivisão. */
export function sonsClick(tipo = 'classico', taxa = 44100) {
  const gerar = (dur, fn) => {
    const n = Math.round(dur * taxa);
    const x = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const t = i / taxa;
      x[i] = fn(t) * Math.min(1, t / 0.0008) * Math.min(1, (dur - t) / 0.003);
    }
    return x;
  };
  let semente = 7;
  const ruido = () => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return semente / 0x3fffffff - 1; };
  const s = (f, t) => Math.sin(2 * Math.PI * f * t);
  const quad = (f, t) => Math.sign(s(f, t)) * 0.6;
  const receitas = {
    classico: (f) => gerar(0.05, (t) => 0.9 * s(f, t) * Math.exp(-t * 90)),
    digital: (f) => gerar(0.035, (t) => (0.55 * quad(f, t) + 0.3 * s(2 * f, t)) * Math.exp(-t * 120)),
    woodblock: (f) => gerar(0.08, (t) => (0.8 * s(f, t) + 0.35 * s(f * 2.71, t)) * Math.exp(-t * 60) + 0.25 * ruido() * Math.exp(-t * 900)),
    cowbell: (f) => gerar(0.22, (t) => (0.45 * quad(f, t) + 0.45 * quad(f * 1.48, t)) * (0.6 * Math.exp(-t * 40) + 0.4 * Math.exp(-t * 12))),
  };
  const fr = { classico: [1600, 1100], digital: [2200, 1650], woodblock: [1250, 950], cowbell: [800, 560] }[tipo] || [1600, 1100];
  const r = receitas[tipo] || receitas.classico;
  const acento = r(fr[0]), tempo = r(fr[1]), sub = r(fr[1]);
  for (let i = 0; i < sub.length; i++) sub[i] *= 0.45;
  for (let i = 0; i < tempo.length; i++) tempo[i] *= 0.75;
  return { acento, tempo, sub };
}

function colar(dest, amostra, pos, ganho = 1) {
  const i0 = Math.round(pos);
  for (let i = 0; i < amostra.length; i++) {
    const p = i0 + i;
    if (p >= 0 && p < dest.length) dest[p] += amostra[i] * ganho;
  }
}

/** Tempos (em segundos) de todas as batidas da grade, com o número do tempo no compasso (0 = "1"). */
export function batidas({ bpm, compasso, primeiroTempo }, duracao) {
  const P = 60 / bpm;
  const out = [];
  const kIni = Math.ceil((-primeiroTempo - 1e-6) / P);
  for (let k = kIni; primeiroTempo + k * P < duracao; k++) {
    out.push({ t: primeiroTempo + k * P, tempo: ((k % compasso) + compasso) % compasso });
  }
  return out;
}

/** Faixa de click do tamanho da música. */
export function gerarClick(grade, duracao, { som = 'classico', acento = true, subdivisao = false } = {}, taxa = 44100) {
  const x = new Float32Array(Math.ceil(duracao * taxa));
  const sons = sonsClick(som, taxa);
  const P = 60 / grade.bpm;
  for (const b of batidas(grade, duracao)) {
    colar(x, b.tempo === 0 && acento ? sons.acento : sons.tempo, b.t * taxa);
    if (subdivisao) colar(x, sons.sub, (b.t + P / 2) * taxa);
  }
  return x;
}

export const PALAVRAS_NUMEROS = ['um', 'dois', 'tres', 'quatro', 'cinco', 'seis'];

/** Trechos da música que tocam (as partes marcadas como "pular" saem). */
export function linhaTocada(partes, duracao) {
  const trechos = [];
  partes.forEach((p, i) => {
    if (p.pular) return;
    const fim = partes[i + 1]?.inicio ?? duracao;
    const ult = trechos[trechos.length - 1];
    if (ult && Math.abs(ult.b - p.inicio) < 1e-3) ult.b = fim;
    else trechos.push({ a: p.inicio, b: fim });
  });
  return trechos.length ? trechos : [{ a: 0, b: duracao }];
}

/**
 * Guia falada: o nome de cada parte é dito no "1" do compasso anterior a ela
 * (e o número logo depois: "Verso… dois"). Partes puladas não são anunciadas,
 * e a próxima parte é anunciada antes do salto.
 * @param palavras { verso: Float32Array, ... } amostras mono na taxa dada
 */
export function gerarGuia(grade, duracao, partes, palavras, taxa = 44100) {
  const x = new Float32Array(Math.ceil(duracao * taxa));
  const compasso = (60 / grade.bpm) * grade.compasso;
  const tocadas = partes.map((p, i) => ({ ...p, i })).filter((p) => !p.pular);
  tocadas.forEach((p, k) => {
    if (k === 0 && p.inicio < compasso * 0.9) return; // primeira parte: anunciada na contagem
    // Ponto em que a parte começa a tocar na linha original: logo após o fim da anterior tocada.
    const anterior = tocadas[k - 1];
    const chegada = anterior ? (partes[anterior.i + 1]?.inicio ?? duracao) : p.inicio;
    let t = chegada - compasso;
    if (t < 0) return;
    // Encaixa no "1" mais próximo da grade.
    const P = 60 / grade.bpm;
    t = grade.primeiroTempo + Math.round((t - grade.primeiroTempo) / P) * P;
    const seq = [p.nome];
    if (p.numero) seq.push(PALAVRAS_NUMEROS[p.numero - 1]);
    for (const w of seq) {
      const a = palavras[w];
      if (!a) continue;
      colar(x, a, t * taxa);
      t += a.length / taxa + 0.04;
    }
  });
  return x;
}

/**
 * Contagem antes da música (click + números falados), de 1 ou 2 compassos.
 * 1 compasso: "um, dois, três, quatro" (ou "Intro… três, quatro" quando a 1ª parte tem nome).
 * 2 compassos: "um… dois…" (nos tempos 1 e 3) e depois a contagem completa, como nas multitracks.
 */
export function gerarContagem(grade, { som = 'classico', acento = true } = {}, palavras = null, primeiraParte = null, taxa = 44100, compassos = 1) {
  const P = 60 / grade.bpm;
  const m = grade.compasso;
  const qtd = Math.max(1, Math.min(2, Math.round(compassos) || 1));
  const n = Math.round(P * m * qtd * taxa);
  const click = new Float32Array(n), guia = new Float32Array(n);
  const sons = sonsClick(som, taxa);
  const falar = (w, t) => { if (w && palavras?.[w]) colar(guia, palavras[w], t * taxa); };
  for (let c = 0; c < qtd; c++) {
    const ultimo = c === qtd - 1;
    for (let b = 0; b < m; b++) {
      const t = (c * m + b) * P;
      colar(click, b === 0 && acento ? sons.acento : sons.tempo, t * taxa);
      if (!palavras) continue;
      if (!ultimo) {
        // compasso de preparação: "um" no 1 e "dois" na metade
        if (b === 0) falar('um', t);
        if (b === Math.floor(m / 2) && m >= 2) falar('dois', t);
      } else if (b < 2 && primeiraParte && palavras[primeiraParte] && m >= 4) {
        if (b === 0) falar(primeiraParte, t);
      } else {
        falar(PALAVRAS_NUMEROS[b], t);
      }
    }
  }
  return { click, guia };
}

/** Recorta um sinal mono ou estéreo pelos trechos tocados e junta. */
export function cortar(canal, trechos, taxa = 44100) {
  const tam = trechos.reduce((s, t) => s + Math.round(t.b * taxa) - Math.round(t.a * taxa), 0);
  const out = new Float32Array(tam);
  let pos = 0;
  for (const t of trechos) {
    const a = Math.round(t.a * taxa), b = Math.min(canal.length, Math.round(t.b * taxa));
    out.set(canal.subarray(a, b), pos);
    // Emenda suave (2 ms) para não estalar.
    if (pos > 0) for (let i = 0; i < 88 && pos + i < tam; i++) out[pos + i] *= i / 88;
    pos += Math.round(t.b * taxa) - a;
  }
  return out;
}
