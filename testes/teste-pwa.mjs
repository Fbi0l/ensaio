// Confere o app instalável: todo arquivo do app está na lista offline do sw.js,
// o manifesto aponta para arquivos que existem e os ícones têm o tamanho certo.
// Uso: node testes/teste-pwa.mjs
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const raiz = new URL('../', import.meta.url).pathname;
let falhas = 0;
const conferir = (ok, msg) => { console.log(`${ok ? 'OK  ' : 'FALHA'} ${msg}`); if (!ok) falhas++; };

const sw = readFileSync(raiz + 'sw.js', 'utf8');
const lista = new Function(`${sw.match(/const VOZES[\s\S]*?\];/)[0]}\n${sw.match(/const PALAVRAS[\s\S]*?\];/)[0]}\n${sw.match(/const ARQUIVOS = \[[\s\S]*?\];/)[0]}\nreturn ARQUIVOS;`)();
const precisa = [
  ...readdirSync(raiz + 'js').filter((f) => f.endsWith('.js')).map((f) => `js/${f}`),
  ...readdirSync(raiz + 'css').map((f) => `css/${f}`),
  ...readdirSync(raiz + 'app').map((f) => `app/${f}`),
  ...['masculina', 'feminina'].flatMap((v) => readdirSync(`${raiz}audio/guia/${v}`).map((f) => `audio/guia/${v}/${f}`)),
];
const faltando = precisa.filter((f) => !lista.includes(f));
conferir(!faltando.length, `todos os arquivos do app guardados para uso offline${faltando.length ? `: faltam ${faltando.join(', ')}` : ''}`);
const inexistentes = lista.filter((f) => !f.endsWith('/') && !existsSync(raiz + f));
conferir(!inexistentes.length, `lista offline sem arquivos inexistentes${inexistentes.length ? `: ${inexistentes.join(', ')}` : ''}`);

// Cada tela lista em modulepreload todos os módulos que usa (baixam juntos, sem um esperar o outro).
const usados = (arq, vistos = new Set()) => {
  for (const [, d] of readFileSync(`${raiz}js/${arq}`, 'utf8').matchAll(/^\s*import\s[^;]*?from\s+'\.\/([\w-]+\.js)'/gm)) if (!vistos.has(d)) { vistos.add(d); usados(d, vistos); }
  return vistos;
};
for (const [pag, inicio] of [['app/index.html', 'biblioteca.js'], ['app/estudio.html', 'estudio.js']]) {
  const tem = new Set([...readFileSync(raiz + pag, 'utf8').matchAll(/modulepreload" href="\.\.\/js\/([\w-]+\.js)"/g)].map((m) => m[1]));
  const quer = new Set([inicio, ...usados(inicio)]);
  const dif = [...[...quer].filter((m) => !tem.has(m)).map((m) => `falta ${m}`), ...[...tem].filter((m) => !quer.has(m)).map((m) => `sobra ${m}`)];
  conferir(!dif.length, `${pag} pré-carrega os módulos certos${dif.length ? `: ${dif.join(', ')}` : ''}`);
}

const { CONFIG } = await import('../js/config.js');
const modelo = new URL(CONFIG.MODELO_WASM);
conferir(existsSync(modelo) && readFileSync(modelo).length === CONFIG.BYTES_WASM, 'modelo de IA existe e BYTES_WASM está certo');

const man = JSON.parse(readFileSync(raiz + 'manifest.webmanifest', 'utf8'));
for (const k of ['id', 'name', 'short_name', 'start_url', 'display', 'icons']) conferir(man[k], `manifesto tem "${k}"`);
for (const img of [...man.icons, ...(man.screenshots || [])]) {
  const arq = raiz + img.src;
  if (!existsSync(arq)) { conferir(false, `${img.src} existe`); continue; }
  if (img.type !== 'image/png') continue;
  const [w, h] = execFileSync('python3', ['-c', `import struct;d=open('${arq}','rb').read(24);print(*struct.unpack('>II',d[16:24]))`]).toString().trim().split(' ');
  conferir(img.sizes === `${w}x${h}`, `${img.src} tem ${img.sizes} (real: ${w}x${h})`);
}
conferir(man.icons.some((i) => i.purpose === 'maskable' && i.sizes === '512x512'), 'ícone maskable 512 (Android)');
conferir(man.icons.some((i) => i.purpose === 'any' && i.sizes === '192x192'), 'ícone 192 (instalação no Chrome)');
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
process.exit(falhas ? 1 : 0);
