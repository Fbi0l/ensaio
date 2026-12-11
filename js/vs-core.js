// Monta a VS (multitrack para tocar ao vivo): faixas separadas, click, guia
// e um arquivo estéreo L/R (click + guia na esquerda, música na direita).
// Sem dependências de tela: roda no worker e nos testes em Node.
import { lerWav, wavCabecalho, pcm16 } from './dsp.js';
import { gerarClick, gerarGuia, gerarContagem, linhaTocada, cortar } from './click-core.js';
import { NOMES_PARTES } from './analise-core.js';

const NOMES = { voz: 'Voz', guitarra: 'Guitarra', baixo: 'Baixo', bateria: 'Bateria', piano: 'Piano', outros: 'Outros' };
const ORDEM = ['bateria', 'baixo', 'guitarra', 'piano', 'outros', 'voz'];

const wav = (canais, taxa) => [wavCabecalho(canais[0].length, canais.length, taxa), pcm16(canais)];

function fmt(seg) {
  const m = Math.floor(seg / 60), s = seg - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

/**
 * @param faixas { nome: ArrayBuffer (WAV) } já no tom escolhido
 * @param volumes { nome: ganho } 0 = fora da mixagem da direita
 * @param palavras { palavra: Float32Array } guia falada (44,1 kHz mono)
 * @param op { separadas, click, guia, lr, contagem, pular, som, acento, subdivisao, titulo, tom }
 * @returns [{ nome, partes: Uint8Array[] }] arquivos para o ZIP
 */
export function montarVS({ faixas, volumes, grade, partes, duracao, palavras, op }, aoAvisar = () => {}) {
  const taxa = 44100;
  const trechos = op.pular ? linhaTocada(partes, duracao) : [{ a: 0, b: duracao }];
  const contagem = op.contagem ? gerarContagem(grade, op, op.guia || op.lr ? palavras : null, partes.find((p) => !p.pular)?.nome) : null;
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
  let direita = null;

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
  if (op.click) arquivos.push({ nome: `${numero()} Click.wav`, partes: wav([click], taxa) });
  if (op.guia) arquivos.push({ nome: `${numero()} Guia.wav`, partes: wav([guia], taxa) });

  // Faixas
  ORDEM.forEach((nome, i) => {
    const buf = faixas[nome];
    if (!buf) return;
    aoAvisar({ fase: 'faixa', nome, feito: i, total: ORDEM.length });
    const { canais } = lerWav(buf);
    const cortados = canais.map((c) => prefixar(cortar(c, trechos, taxa)));
    if (op.separadas) arquivos.push({ nome: `${numero()} ${NOMES[nome]}.wav`, partes: wav(cortados, taxa) });
    const g = volumes[nome] ?? 1;
    if (op.lr && g > 0) {
      if (!direita) direita = new Float32Array(cortados[0].length);
      const [l, r = l] = cortados;
      for (let k = 0; k < direita.length && k < l.length; k++) direita[k] += 0.5 * g * (l[k] + r[k]);
    }
  });

  if (op.lr) {
    const tam = Math.max(click?.length || 0, direita?.length || 0);
    const esq = new Float32Array(tam);
    if (click) for (let k = 0; k < click.length; k++) esq[k] += click[k] * 0.8;
    if (guia) for (let k = 0; k < guia.length; k++) esq[k] += guia[k] * 0.9;
    const dir = new Float32Array(tam);
    if (direita) {
      // Evita estourar: normaliza só se passar de 0 dBFS.
      let pico = 0;
      for (const v of direita) pico = Math.max(pico, Math.abs(v));
      const g = pico > 0.98 ? 0.98 / pico : 1;
      for (let k = 0; k < direita.length; k++) dir[k] = direita[k] * g;
    }
    arquivos.unshift({ nome: lrNome, partes: wav([esq, dir], taxa) });
  }

  // Resumo em texto
  const linhas = [
    `${op.titulo}`,
    '',
    `BPM: ${grade.bpm}  ·  Compasso: ${grade.compasso}/4  ·  Tom: ${op.tom || '-'}`,
    op.contagem ? `Começa com 1 compasso de contagem (${(pre / taxa).toFixed(2)} s).` : 'Sem contagem no início.',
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
  arquivos.push({ nome: 'LEIA-ME.txt', partes: [new TextEncoder().encode(linhas.filter((l, i, a) => l || a[i - 1]).join('\r\n'))] });
  return arquivos;
}
