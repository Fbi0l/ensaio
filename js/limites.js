// Limites do aparelho, medidos em testes/teste-carga.mjs (dezembro de 2026):
// - memória: a separação precisa de ~135 MB por minuto de música além do básico
//   (15 min ≈ 2 GB); tom e VS ficam abaixo disso.
// - espaço: durante a separação os pedaços ficam em WAV (~61 MB por minuto); no fim as
//   faixas são compactadas em Opus (~6 MB por minuto) e os pedaços apagados.
// Melhor recusar com uma mensagem clara do que deixar a aba fechar no meio.

export const MB_POR_MINUTO_MEMORIA = 135;
export const MB_POR_MINUTO_ESPACO = 61;
export const MINUTOS_MAXIMO = 15;

/**
 * Duração máxima (minutos) que este aparelho aguenta separar.
 * @param memoriaGB navigator.deviceMemory (Chrome/Edge/Android; arredondado, até 8) ou undefined
 * @param celular true em celular/tablet
 */
export function limiteMinutos(memoriaGB, celular) {
  if (!memoriaGB) return celular ? 6 : 10; // Safari/Firefox não informam: valor seguro
  if (memoriaGB >= 8) return celular ? 10 : MINUTOS_MAXIMO;
  if (memoriaGB >= 4) return celular ? 6 : 10;
  if (memoriaGB >= 2) return 4;
  return 3;
}

export function ehCelular(nav = globalThis.navigator) {
  if (!nav) return false;
  if (nav.userAgentData?.mobile != null) return nav.userAgentData.mobile;
  return /android|iphone|ipad|ipod|mobile/i.test(nav.userAgent || '') || (nav.platform === 'MacIntel' && nav.maxTouchPoints > 1);
}

/** Espaço (MB) que as faixas de uma música desta duração vão ocupar. */
export const espacoNecessarioMB = (segundos) => Math.ceil((segundos / 60) * MB_POR_MINUTO_ESPACO);

/**
 * Confere duração e espaço antes de separar. Devolve null se pode, ou a mensagem do motivo.
 * @param segundos duração da música
 * @param estimativa resultado de navigator.storage.estimate() (ou null)
 */
export function podeSeparar(segundos, { memoriaGB, celular, estimativa } = {}) {
  const max = limiteMinutos(memoriaGB, celular);
  if (segundos > max * 60) {
    const onde = celular ? 'neste celular' : 'neste aparelho';
    return `Músicas de até ${max} minutos ${onde} (esta tem ${Math.ceil(segundos / 60)}). Corte a música ou use um ${celular ? 'computador' : 'computador com mais memória'}.`;
  }
  if (estimativa?.quota) {
    const livreMB = (estimativa.quota - (estimativa.usage || 0)) / 2 ** 20;
    // Durante a separação os pedaços (WAV) ficam guardados até as faixas finais serem salvas.
    const precisa = espacoNecessarioMB(segundos) * 1.25;
    if (livreMB < precisa) return `Falta espaço no aparelho: esta música precisa de uns ${Math.ceil(precisa)} MB e há ${Math.floor(livreMB)} MB livres para o app. Apague músicas antigas e tente de novo.`;
  }
  return null;
}
