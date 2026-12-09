// Ponte entre a tela e o Web Worker da separação.
import { CONFIG } from './config.js';
import { FAIXAS } from './separacao-core.js';
import { gerarWav, energia, picos } from './audio-util.js';

let worker = null;

function obterWorker() {
  if (!worker) worker = new Worker(new URL('./separador.worker.js', import.meta.url), { type: 'module' });
  return worker;
}

export function cancelarSeparacao() {
  worker?.postMessage({ tipo: 'cancelar' });
}

/**
 * Separa o áudio decodificado nas 6 faixas.
 * @returns {Promise<{faixas: Object, motor: string}>}
 */
export function separarAudio({ esquerdo, direito }, aoAvisar, opcoes = {}) {
  const w = obterWorker();
  return new Promise((resolve, reject) => {
    w.onmessage = (ev) => {
      const m = ev.data;
      if (m.tipo === 'pronto') {
        const faixas = {};
        FAIXAS.forEach((nome, i) => {
          const [l, r] = m.faixas[i];
          faixas[nome] = {
            wav: gerarWav(l, r),
            nivel: Math.max(energia(l), energia(r)),
            picos: picos(l),
          };
        });
        resolve({ faixas, motor: m.motor });
      } else if (m.tipo === 'erro') {
        reject(new Error(m.mensagem));
      } else {
        aoAvisar?.(m);
      }
    };
    w.onerror = (e) => reject(new Error(e.message || 'Falha no processamento.'));
    // Cópias: o arquivo original continua disponível na tela.
    const l = new Float32Array(esquerdo);
    const r = new Float32Array(direito);
    w.postMessage({ tipo: 'separar', esquerdo: l, direito: r, config: { ...CONFIG, ...opcoes } }, [l.buffer, r.buffer]);
  });
}
