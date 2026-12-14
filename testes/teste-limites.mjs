// Limites por aparelho: duração máxima e espaço livre antes de separar.
// Uso: node testes/teste-limites.mjs
import { limiteMinutos, podeSeparar, espacoNecessarioMB } from '../js/limites.js';
let falhas = 0;
const conferir = (ok, msg) => { console.log(`${ok ? 'OK  ' : 'FALHA'} ${msg}`); if (!ok) falhas++; };
conferir(limiteMinutos(8, false) === 15, 'PC com 8 GB ou mais: até 15 min');
conferir(limiteMinutos(4, true) === 6, 'celular com 4 GB: até 6 min');
conferir(limiteMinutos(undefined, true) === 6, 'iPhone (não informa memória): até 6 min');
conferir(limiteMinutos(1, true) === 3, 'aparelho com 1 GB: até 3 min');
conferir(podeSeparar(5 * 60, { memoriaGB: 4, celular: true }) === null, 'música de 5 min num celular de 4 GB: pode');
conferir(/até 6 minutos neste celular/.test(podeSeparar(8 * 60, { memoriaGB: 4, celular: true })), 'música de 8 min num celular de 4 GB: avisa o limite');
const pouco = { quota: 250 * 2 ** 20, usage: 100 * 2 ** 20 };
conferir(/Falta espaço/.test(podeSeparar(4 * 60, { memoriaGB: 8, estimativa: pouco })), `sem espaço: avisa (4 min precisa de ~${espacoNecessarioMB(240)} MB)`);
console.log(falhas ? `\n${falhas} falha(s)` : '\nTudo certo.');
if (falhas) process.exitCode = 1;
