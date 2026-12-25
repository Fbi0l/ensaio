// Monta a VS (multitrack para tocar ao vivo): faixas separadas, click, guia
// e um arquivo estéreo L/R (click + guia na esquerda, música na direita).
// Sem dependências de tela: roda no worker e nos testes em Node.
import { wavInt16, wavCabecalho, wavBytes } from './dsp.js';
import { gerarClick, gerarGuia, gerarContagem, linhaTocada, cortar } from './click-core.js';
import { NOMES_PARTES, nomeCompasso } from './analise-core.js';
import { entradaZip } from './zip.js';

const NOMES = { voz: 'Voz', guitarra: 'Guitarra', baixo: 'Baixo', bateria: 'Bateria', piano: 'Piano', outros: 'Outros' };
const ORDEM = ['bateria', 'baixo', 'guitarra', 'piano', 'outros', 'voz'];

/** Recorta um PCM 16 bits intercalado pelos trechos tocados, com `pre` amostras de silêncio antes. */
function cortarInt16({ pcm, canais }, trechos, pre, taxa) {
  const tam = pre + trechos.reduce((s, t) => s + Math.round(t.b * taxa) - Math.round(t.a * taxa), 0);
  const out = new Int16Array(tam * canais);
  let pos = pre;
  for (const t of trechos) {
    const a = Math.round(t.a * taxa), b = Math.round(t.b * taxa);
    const fim = Math.min(b, pcm.length / canais);
    out.set(pcm.subarray(a * canais, fim * canais), pos * canais);
    if (pos > pre) for (let i = 0; i < 88; i++) for (let c = 0; c < canais; c++) out[(pos + i) * canais + c] *= i / 88; // emenda suave
    pos += b - a;
  }
  return out;
}

function fmt(seg) {
  const m = Math.floor(seg / 60), s = seg - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/**
 * @param faixas { nome: faixa lida por lerAudio() ou ArrayBuffer WAV } já no tom escolhido
 * @param volumes { nome: ganho } 0 = fora da mixagem da direita
 * @param palavras { palavra: Float32Array } guia falada (44,1 kHz mono)
 * @param op { separadas, click, guia, lr, contagem (0, 1 ou 2 compassos), pular, som, acento, subdivisao, titulo, tom }
 * @returns [{ nome, blob, crc, tam }] arquivos para o ZIP (criarZip)
 */
export function montarVS({ faixas, volumes, grade, partes, duracao, palavras, op }, aoAvisar = () => {}) {
  const taxa = 44100;
  const trechos = op.pular ? linhaTocada(partes, duracao) : [{ a: 0, b: duracao }];
  const compassosContagem = op.contagem === true ? 1 : Number(op.contagem) || 0;
  const contagem = compassosContagem ? gerarContagem(grade, op, op.guia || op.lr ? palavras : null, partes.find((p) => !p.pular)?.nome, taxa, compassosContagem) : null;
  const pre = contagem ? contagem.click.length : 0;
  const prefixar = (x) => {
    if (!pre) return x;
    const out = new Float32Array(pre + x.length);
    out.set(x, pre);
    return out;
  };
  const arquivos = [];
  let n = 0;
  const numero = () => String(++n).padStart(2, '0');
  // Cada arquivo vira Blob assim que fica pronto (não acumula tudo na memória).
  const guardar = (nome, canais) => arquivos.push(entradaZip(nome, [wavBytes(canais, taxa)]));

  // Click e guia (mono)
  let click = null, guia = null;
  if (op.click || op.lr) {
    click = prefixar(cortar(gerarClick(grade, duracao, op, taxa), trechos, taxa));
    if (contagem) click.set(contagem.click);
  }
  if (op.guia || op.lr) {
    guia = prefixar(cortar(gerarGuia(grade, duracao, partes, palavras, taxa), trechos, taxa));
    if (contagem) guia.set(contagem.guia);
  }
  const lrNome = '00 VS L-R (click e guia na esquerda, musica na direita).wav';
  if (op.click) guardar(`${numero()} Click.wav`, [click]);
  if (op.guia) guardar(`${numero()} Guia.wav`, [guia]);

  // Faixas: cortadas direto em 16 bits; a mistura da direita é somada na hora.
  let direita = null;
  ORDEM.forEach((nome, i) => {
    const buf = faixas[nome];
    if (!buf) return;
    aoAvisar({ fase: 'faixa', nome, feito: i, total: ORDEM.length });
    const fonte = buf.pcm ? buf : wavInt16(buf); // faixa já lida (lerAudio) ou WAV
    const cortado = cortarInt16(fonte, trechos, pre, taxa);
    const c = fonte.canais;
    if (op.separadas) arquivos.push(entradaZip(`${numero()} ${NOMES[nome]}.wav`, [wavCabecalho(cortado.length / c, c, taxa), new Uint8Array(cortado.buffer)]));
    const g = volumes[nome] ?? 1;
    if (op.lr && g > 0) {
      const amostras = cortado.length / c;
      if (!direita) direita = new Float32Array(amostras);
      const k = g / (32768 * c);
      for (let j = 0; j < amostras && j < direita.length; j++) {
        let v = 0;
        for (let q = 0; q < c; q++) v += cortado[j * c + q];
        direita[j] += v * k;
      }
    }
  });

  if (op.lr) {
    const tam = Math.max(click?.length || 0, direita?.length || 0);
    const esq = new Float32Array(tam);
    if (click) for (let k = 0; k < click.length; k++) esq[k] += click[k] * 0.8;
    if (guia) for (let k = 0; k < guia.length; k++) esq[k] += guia[k] * 0.9;
    click = guia = null;
    let dir = direita || new Float32Array(tam);
    if (dir.length < tam) { const d = new Float32Array(tam); d.set(dir); dir = d; }
    // Evita estourar: normaliza só se passar de 0 dBFS.
    let pico = 0;
    for (const v of dir) pico = Math.max(pico, Math.abs(v));
    if (pico > 0.98) { const g = 0.98 / pico; for (let k = 0; k < dir.length; k++) dir[k] *= g; }
    arquivos.unshift(entradaZip(lrNome, [wavBytes([esq, dir], taxa)]));
  }

  // Resumo em texto
  const linhas = [
    `${op.titulo}`,
    '',
    `BPM: ${grade.bpm}  ·  Compasso: ${nomeCompasso(grade.compasso)}  ·  Tom: ${op.tom || '-'}`,
    contagem ? `Começa com ${compassosContagem} compasso${compassosContagem > 1 ? 's' : ''} de contagem (${(pre / taxa).toFixed(2)} s).` : 'Sem contagem no início.',
    op.pular && partes.some((p) => p.pular) ? 'Partes marcadas como "pular" foram cortadas.' : '',
    '',
    'Partes (tempo nos arquivos):',
  ];
  let desloc = pre / taxa, cursor = 0;
  for (const t of trechos) {
    for (const p of partes) {
      if (p.inicio >= t.a - 1e-3 && p.inicio < t.b - 1e-3) linhas.push(`  ${fmt(desloc + cursor + (p.inicio - t.a))}  ${NOMES_PARTES[p.nome] || p.nome}${p.numero ? ` ${p.numero}` : ''}`);
    }
    cursor += t.b - t.a;
  }
  linhas.push('', 'Arquivos WAV 44,1 kHz, 16 bits. Feito no Ensaio (fbi0l.github.io/ensaio).');
  arquivos.push(entradaZip('LEIA-ME.txt', [new TextEncoder().encode(linhas.filter((l, i, a) => l || a[i - 1]).join('\r\n'))]));
  return arquivos;
}
