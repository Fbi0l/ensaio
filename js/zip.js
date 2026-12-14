// ZIP sem compressão (WAV quase não comprime), montado em partes para
// não precisar juntar centenas de MB num único bloco de memória.

const TABELA = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(partes, crc = 0) {
  let c = ~crc >>> 0;
  for (const p of partes) for (let i = 0; i < p.length; i++) c = TABELA[(c ^ p[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/**
 * Um arquivo pronto para o ZIP: o CRC é calculado agora e os dados viram Blob,
 * para não segurar todos os arquivos em memória até o fim.
 */
export function entradaZip(nome, partes) {
  return { nome, crc: crc32(partes), tam: partes.reduce((s, p) => s + p.length, 0), blob: new Blob(partes) };
}

/**
 * @param arquivos [{ nome, partes: Uint8Array[] }] ou [{ nome, blob, crc, tam }] (de entradaZip)
 * @returns {Blob}
 */
export function criarZip(arquivos) {
  const enc = new TextEncoder();
  const blocos = [];
  const central = [];
  let pos = 0;
  const agora = new Date();
  const hora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
  const data = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
  for (const a of arquivos) {
    const nome = enc.encode(a.nome);
    const tam = a.blob ? a.tam : a.partes.reduce((s, p) => s + p.length, 0);
    const crc = a.blob ? a.crc : crc32(a.partes);
    const loc = new DataView(new ArrayBuffer(30));
    loc.setUint32(0, 0x04034b50, true); loc.setUint16(4, 20, true); loc.setUint16(6, 0x0800, true);
    loc.setUint16(8, 0, true); loc.setUint16(10, hora, true); loc.setUint16(12, data, true);
    loc.setUint32(14, crc, true); loc.setUint32(18, tam, true); loc.setUint32(22, tam, true);
    loc.setUint16(26, nome.length, true); loc.setUint16(28, 0, true);
    blocos.push(new Uint8Array(loc.buffer), nome, ...(a.blob ? [a.blob] : a.partes));
    const cen = new DataView(new ArrayBuffer(46));
    cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true); cen.setUint16(8, 0x0800, true);
    cen.setUint16(10, 0, true); cen.setUint16(12, hora, true); cen.setUint16(14, data, true);
    cen.setUint32(16, crc, true); cen.setUint32(20, tam, true); cen.setUint32(24, tam, true);
    cen.setUint16(28, nome.length, true); cen.setUint32(42, pos, true);
    central.push(new Uint8Array(cen.buffer), nome);
    pos += 30 + nome.length + tam;
  }
  const tamCentral = central.reduce((s, p) => s + p.length, 0);
  const fim = new DataView(new ArrayBuffer(22));
  fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, arquivos.length, true); fim.setUint16(10, arquivos.length, true);
  fim.setUint32(12, tamCentral, true); fim.setUint32(16, pos, true);
  return new Blob([...blocos, ...central, new Uint8Array(fim.buffer)], { type: 'application/zip' });
}
