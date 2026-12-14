// Tocar ao vivo no estúdio: modo repertório (anterior/próxima música, seguir
// sozinho) e pedal ou teclado configurável. Pedais Bluetooth de virar página
// mandam teclas (PageDown/PageUp, setas, Enter…): cada ação aceita a tecla que
// a pessoa apertar em "Mudar".
import * as db from './armazenamento.js';
import { avisar, escapar } from './ui.js';

const $ = (id) => document.getElementById(id);
const CHAVE_PEDAL = 'ensaio-pedal';

export const ACOES = {
  tocar: 'Tocar / pausar',
  proximaParte: 'Próxima parte',
  parteAnterior: 'Parte anterior',
  proximaMusica: 'Próxima música',
  musicaAnterior: 'Música anterior',
};
const PADRAO = { tocar: ' ', proximaParte: 'PageDown', parteAnterior: 'PageUp', proximaMusica: ']', musicaAnterior: '[' };
const nomeTecla = (k) => ({ ' ': 'Espaço', PageDown: 'Page Down', PageUp: 'Page Up', ArrowRight: '→', ArrowLeft: '←', ArrowUp: '↑', ArrowDown: '↓', Enter: 'Enter' }[k] || (k.length === 1 ? k.toUpperCase() : k));

function lerMapa() {
  try { return { ...PADRAO, ...JSON.parse(localStorage.getItem(CHAVE_PEDAL) || '{}') }; } catch { return { ...PADRAO }; }
}
function gravarMapa(m) {
  try { localStorage.setItem(CHAVE_PEDAL, JSON.stringify(m)); } catch { /* sem armazenamento: vale só agora */ }
}

/**
 * Liga pedal/teclado e, se a página veio de um repertório (?rep=), a barra do repertório.
 * @returns {(e: KeyboardEvent) => boolean} trata a tecla; true se usou
 */
export async function iniciarControleAoVivo({ projeto, mixer, aoVivo, tocarOuPausar }) {
  const params = new URLSearchParams(location.search);
  let rep = null, pos = -1, titulos = {};
  if (params.get('rep')) {
    rep = await db.lerRepertorio(params.get('rep')).catch(() => null);
    if (rep) {
      const projetos = await db.listarProjetos();
      titulos = Object.fromEntries(projetos.map((p) => [p.id, p.titulo]));
      rep.musicas = rep.musicas.filter((m) => titulos[m]);
      pos = rep.musicas.indexOf(projeto.id);
      if (pos < 0) rep = null;
    }
  }

  const irParaMusica = (delta, { tocar = false } = {}) => {
    if (!rep) { avisar('Abra a música por um repertório para trocar de música pelo pedal.'); return; }
    const alvo = pos + delta;
    if (alvo < 0 || alvo >= rep.musicas.length) { avisar(delta > 0 ? 'Esta é a última música do repertório.' : 'Esta é a primeira música do repertório.'); return; }
    mixer.pausar();
    location.href = `estudio.html?id=${rep.musicas[alvo]}&rep=${rep.id}${tocar ? '&tocar=1' : ''}`;
  };

  // ---------- Barra do repertório ----------
  if (rep) {
    const seguir = () => { try { return localStorage.getItem('ensaio-seguir') === '1'; } catch { return false; } };
    const prox = rep.musicas[pos + 1];
    const barra = document.createElement('nav');
    barra.className = 'barra-repertorio vidro';
    barra.setAttribute('aria-label', 'Repertório');
    barra.innerHTML = `
      <button class="botao" data-rep="-1" ${pos ? '' : 'disabled'} aria-label="Música anterior">◀ Anterior</button>
      <div class="rep-info">
        <strong>${escapar(rep.nome)}</strong> <span class="suave">· ${pos + 1} de ${rep.musicas.length}</span>
        <div class="suave rep-proxima">${prox ? `Próxima: ${escapar(titulos[prox])}` : 'Última música'}</div>
      </div>
      <label class="linha" title="Quando a música acabar, abre e toca a próxima"><input type="checkbox" id="seguir-sozinho" ${seguir() ? 'checked' : ''}> Seguir sozinho</label>
      <button class="botao principal" data-rep="1" ${prox ? '' : 'disabled'} aria-label="Próxima música">Próxima ▶</button>`;
    document.querySelector('header.topo').after(barra);
    barra.addEventListener('click', (e) => { const b = e.target.closest('[data-rep]'); if (b) irParaMusica(Number(b.dataset.rep)); });
    $('seguir-sozinho').addEventListener('change', (e) => { try { localStorage.setItem('ensaio-seguir', e.target.checked ? '1' : '0'); } catch { /* ok */ } });
    mixer.lider.addEventListener('ended', () => { if (seguir() && prox) irParaMusica(1, { tocar: true }); });
    // Veio da música anterior com "seguir sozinho": tenta começar sozinho
    // (o navegador pode exigir um toque; aí o aviso pede).
    if (params.get('tocar') === '1') {
      history.replaceState(null, '', `${location.pathname}?id=${projeto.id}&rep=${rep.id}`);
      setTimeout(() => {
        Promise.resolve(tocarOuPausar()).catch(() => avisar('Toque em ▶ para começar esta música.'));
      }, 400);
    }
    document.title = `${projeto.titulo} · ${rep.nome} · Ensaio`;
  }

  // ---------- Pedal e teclado ----------
  let mapa = lerMapa();
  let aprendendo = null;
  const executar = {
    tocar: () => tocarOuPausar(),
    proximaParte: () => { const n = aoVivo.irParaParte(1); avisar(n ? `▶ ${n}` : 'Última parte.'); },
    parteAnterior: () => { const n = aoVivo.irParaParte(-1); avisar(n ? `◀ ${n}` : 'Primeira parte.'); },
    proximaMusica: () => irParaMusica(1, { tocar: mixer.tocando }),
    musicaAnterior: () => irParaMusica(-1, { tocar: mixer.tocando }),
  };

  function desenharPainel() {
    const lista = $('lista-pedal');
    if (!lista) return;
    lista.innerHTML = Object.entries(ACOES).map(([acao, nome]) => `
      <li>
        <span>${nome}</span>
        <kbd>${aprendendo === acao ? 'aperte o pedal…' : escapar(nomeTecla(mapa[acao]))}</kbd>
        <button class="botao" data-aprender="${acao}" aria-label="Mudar a tecla de ${nome}">${aprendendo === acao ? 'Cancelar' : 'Mudar'}</button>
      </li>`).join('');
  }
  $('lista-pedal')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-aprender]');
    if (!b) return;
    aprendendo = aprendendo === b.dataset.aprender ? null : b.dataset.aprender;
    desenharPainel();
  });
  $('pedal-padrao')?.addEventListener('click', () => { mapa = { ...PADRAO }; gravarMapa(mapa); aprendendo = null; desenharPainel(); avisar('Teclas do pedal voltaram ao padrão.'); });
  desenharPainel();

  /** Chamado pelo estúdio a cada tecla; devolve true se a tecla era do pedal. */
  return function tratarTecla(e, emBotao = false) {
    if (aprendendo) {
      if (e.key === 'Escape') { aprendendo = null; desenharPainel(); return true; }
      if (['Shift', 'Control', 'Alt', 'Meta', 'Tab'].includes(e.key)) return false;
      e.preventDefault();
      for (const [a, k] of Object.entries(mapa)) if (k === e.key && a !== aprendendo) mapa[a] = ''; // tecla só faz uma coisa
      mapa[aprendendo] = e.key;
      gravarMapa(mapa);
      avisar(`${ACOES[aprendendo]}: ${nomeTecla(e.key)}`, 'ok');
      aprendendo = null;
      desenharPainel();
      return true;
    }
    if (emBotao) return false; // Espaço/Enter num botão focado continuam clicando nele
    const acao = Object.keys(mapa).find((a) => mapa[a] && mapa[a] === e.key);
    if (!acao) return false;
    e.preventDefault();
    Promise.resolve(executar[acao]()).catch((err) => avisar(err.message, 'erro'));
    return true;
  };
}
