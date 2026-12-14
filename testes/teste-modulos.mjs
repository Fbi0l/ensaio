// Carrega cada módulo do app (e os workers) para pegar erro de ligação antes de publicar:
// nome declarado duas vezes, import de algo que não existe, erro de sintaxe.
// Erros de "ambiente" (falta de window, document, self do navegador) são ignorados.
// Uso: node testes/teste-modulos.mjs
import { readdirSync } from 'node:fs';
const pasta = new URL('../js/', import.meta.url);
const LIGACAO = /already been declared|does not provide an export|SyntaxError|Unexpected token|is not defined in module|Cannot find module/i;
let falhas = 0;
globalThis.self ??= globalThis;
for (const f of readdirSync(pasta).filter((x) => x.endsWith('.js')).sort()) {
  try {
    await import(new URL(f, pasta));
    console.log(`OK    ${f}`);
  } catch (e) {
    const msg = `${e.name}: ${e.message}`;
    if (LIGACAO.test(msg) || e instanceof SyntaxError) { console.log(`FALHA ${f}: ${msg}`); falhas++; }
    else console.log(`OK    ${f} (carregou; parou só por falta do navegador)`);
  }
}
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
if (falhas) process.exitCode = 1;
