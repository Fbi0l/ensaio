// Gera uma música sintética com estrutura conhecida (faixas separadas),
// para testar a análise de BPM, compasso, tom e partes sem arquivo real.

const NOTA = { C: 0, 'C#': 1, D: 2, Eb: 3, E: 4, F: 5, 'F#': 6, G: 7, Ab: 8, A: 9, Bb: 10, B: 11 };
const freq = (midi) => 440 * 2 ** ((midi - 69) / 12);

// Acordes em G: I=G, ii=Am, IV=C, V=D, vi=Em
const ACORDES = {
  G: [55, 59, 62], Am: [57, 60, 64], C: [48, 52, 55], D: [50, 54, 57], Em: [52, 55, 59],
};
const RAIZ = { G: 43, Am: 45, C: 36, D: 38, Em: 40 };

export const ESTRUTURA = [
  { nome: 'intro', compassos: 4, acordes: ['G', 'D', 'Em', 'C'], voz: false, bateria: 1 },
  { nome: 'verso', compassos: 8, acordes: ['Em', 'C', 'G', 'D'], voz: 1, bateria: 1 },
  { nome: 'pre-refrao', compassos: 4, acordes: ['C', 'D', 'C', 'D'], voz: 2, bateria: 1 },
  { nome: 'refrao', compassos: 8, acordes: ['G', 'D', 'Em', 'C'], voz: 3, bateria: 2 },
  { nome: 'verso', compassos: 8, acordes: ['Em', 'C', 'G', 'D'], voz: 1, bateria: 1 },
  { nome: 'pre-refrao', compassos: 4, acordes: ['C', 'D', 'C', 'D'], voz: 2, bateria: 1 },
  { nome: 'refrao', compassos: 8, acordes: ['G', 'D', 'Em', 'C'], voz: 3, bateria: 2 },
  { nome: 'ponte', compassos: 8, acordes: ['Am', 'C', 'Em', 'D'], voz: 4, bateria: 0 },
  { nome: 'refrao', compassos: 8, acordes: ['G', 'D', 'Em', 'C'], voz: 3, bateria: 2 },
  { nome: 'final', compassos: 4, acordes: ['G', 'D', 'Em', 'C'], voz: false, bateria: 1 },
];

const MELODIAS = {
  1: [64, 62, 59, 62, 64, 67, 66, 64], // verso
  2: [60, 62, 64, 66, 67, 66, 64, 62], // pré
  3: [71, 69, 67, 69, 71, 74, 72, 71], // refrão
  4: [69, 72, 71, 67, 66, 64, 66, 69], // ponte
};

export function gerarMusica({ bpm = 124, taxa = 22050, anacruse = 0.37 } = {}) {
  const P = 60 / bpm;
  const totalComp = ESTRUTURA.reduce((s, p) => s + p.compassos, 0);
  const dur = anacruse + totalComp * 4 * P + 1.5;
  const n = Math.ceil(dur * taxa);
  const faixas = { bateria: new Float32Array(n), baixo: new Float32Array(n), piano: new Float32Array(n), voz: new Float32Array(n), guitarra: new Float32Array(n), outros: new Float32Array(n) };
  let semente = 12345;
  const ruido = () => { semente = (semente * 1103515245 + 12345) & 0x7fffffff; return semente / 0x3fffffff - 1; };

  const tom = (dest, t, f, d, amp, harm = [1, 0.5, 0.25], decai = 3, vib = 0) => {
    const i0 = Math.floor(t * taxa), len = Math.floor(d * taxa);
    for (let i = 0; i < len && i0 + i < n; i++) {
      const s = i / taxa;
      const env = Math.min(1, s / 0.01) * Math.exp(-s * decai) * Math.min(1, (d - s) / 0.02);
      const fv = f * (1 + vib * Math.sin(2 * Math.PI * 5.5 * s));
      let v = 0;
      harm.forEach((h, k) => { v += h * Math.sin(2 * Math.PI * fv * (k + 1) * s); });
      dest[i0 + i] += amp * env * v;
    }
  };
  const bumbo = (t, amp) => {
    const i0 = Math.floor(t * taxa);
    let fase = 0;
    for (let i = 0; i < 0.25 * taxa && i0 + i < n; i++) {
      const s = i / taxa;
      fase += (2 * Math.PI * (50 + 90 * Math.exp(-s * 30))) / taxa;
      faixas.bateria[i0 + i] += amp * Math.sin(fase) * Math.exp(-s * 14);
    }
  };
  const caixa = (t, amp, dec = 20) => {
    const i0 = Math.floor(t * taxa);
    for (let i = 0; i < 0.2 * taxa && i0 + i < n; i++) faixas.bateria[i0 + i] += amp * ruido() * Math.exp(-(i / taxa) * dec);
  };

  const verdade = [];
  let t = anacruse;
  // Anacruse: pratinho
  caixa(0.02, 0.05, 60);
  for (const parte of ESTRUTURA) {
    verdade.push({ nome: parte.nome, inicio: t });
    for (let c = 0; c < parte.compassos; c++) {
      const ac = parte.acordes[c % parte.acordes.length];
      for (let b = 0; b < 4; b++) {
        const tb = t + b * P;
        // bateria
        if (parte.bateria >= 1) {
          if (b === 0) bumbo(tb, 0.9);
          if (b === 2 && parte.bateria === 2) bumbo(tb, 0.7);
          if (b === 1 || b === 3) caixa(tb, parte.bateria === 2 ? 0.45 : 0.25);
          caixa(tb, 0.06, 80); caixa(tb + P / 2, 0.04, 80);
        } else if (b === 0) caixa(tb, 0.05, 80);
        // baixo
        tom(faixas.baixo, tb, freq(RAIZ[ac] - 12 + 12), P * 0.95, b === 0 ? 0.35 : 0.25, [1, 0.4, 0.2], 2);
        // piano: acorde no 1 e no 3
        if (b === 0 || b === 2) for (const m of ACORDES[ac]) tom(faixas.piano, tb, freq(m), P * 1.9, b === 0 ? 0.12 : 0.08, [1, 0.3, 0.15, 0.08], 1.5);
        // guitarra: palhetada nas colcheias no refrão
        if (parte.bateria === 2) for (const m of ACORDES[ac]) { tom(faixas.guitarra, tb, freq(m + 12), P * 0.45, 0.05, [1, 0.6, 0.4, 0.3], 4); tom(faixas.guitarra, tb + P / 2, freq(m + 12), P * 0.45, 0.04, [1, 0.6, 0.4, 0.3], 4); }
        // pad
        tom(faixas.outros, tb, freq(ACORDES[ac][0] + 24), P, 0.02, [1], 0);
      }
      if (parte.voz) {
        const mel = MELODIAS[parte.voz];
        for (let k = 0; k < 2; k++) {
          const nota = mel[(c * 2 + k) % mel.length];
          tom(faixas.voz, t + k * 2 * P + 0.03, freq(nota), 2 * P * 0.92, parte.voz === 3 ? 0.22 : 0.15, [1, 0.5, 0.3, 0.2], 0.3, 0.008);
        }
      }
      t += 4 * P;
    }
  }
  return { faixas, taxa, duracao: dur, verdade, bpm, primeiroTempo: anacruse };
}
