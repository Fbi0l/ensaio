// Repertórios em "Minhas músicas": listas de músicas para o culto ou o show,
// na ordem em que vão ser tocadas. "Tocar ao vivo" abre a 1ª no estúdio em modo
// repertório (anterior/próxima música e pedal).
import * as db from './armazenamento.js';
import { avisar, icone, escapar } from './ui.js';
import { formatarTempo } from './audio-util.js';

const $ = (id) => document.getElementById(id);

export async function mostrarRepertorios(projetos) {
  const area = $('repertorios');
  if (!area) return;
  const reps = await db.listarRepertorios().catch(() => []);
  const porId = Object.fromEntries(projetos.map((p) => [p.id, p]));
  const opcoes = (r) => projetos.filter((p) => !r.musicas.includes(p.id))
    .map((p) => `<option value="${p.id}">${escapar(p.titulo)}</option>`).join('');
  area.innerHTML = `
    <div class="linha repertorios-topo">
      <h2 id="titulo-repertorios">Repertórios</h2>
      <form class="linha novo-repertorio" id="novo-repertorio">
        <label class="sr" for="nome-repertorio">Nome do repertório</label>
        <input id="nome-repertorio" maxlength="60" placeholder="Ex.: Culto de domingo" autocomplete="off">
        <button class="botao" type="submit">+ Novo repertório</button>
      </form>
    </div>
    ${reps.length ? '' : '<p class="suave" style="margin:0">Monte a lista de músicas do culto ou do show e toque em sequência, com pedal ou teclado.</p>'}
    <div class="grade-repertorios">
    ${reps.map((r) => {
      const musicas = r.musicas.filter((m) => porId[m]);
      const total = musicas.reduce((s, m) => s + (porId[m].duracao || 0), 0);
      return `
      <article class="repertorio vidro" data-rep="${r.id}">
        <header class="linha">
          <label class="sr" for="rep-nome-${r.id}">Nome do repertório</label>
          <input class="nome-rep" id="rep-nome-${r.id}" value="${escapar(r.nome)}" maxlength="60" data-renomear="${r.id}">
          <span class="suave">${musicas.length} música${musicas.length === 1 ? '' : 's'} · ${formatarTempo(total)}</span>
        </header>
        <ol class="musicas-rep">
          ${musicas.map((m, i) => `
            <li>
              <span class="pos">${i + 1}</span>
              <span class="nome">${escapar(porId[m].titulo)}</span>
              <span class="acoes-parte">
                <button class="botao redondo" data-subir="${i}" aria-label="Subir ${escapar(porId[m].titulo)}" ${i ? '' : 'disabled'}>↑</button>
                <button class="botao redondo" data-descer="${i}" aria-label="Descer ${escapar(porId[m].titulo)}" ${i < musicas.length - 1 ? '' : 'disabled'}>↓</button>
                <button class="botao redondo perigo" data-tirar="${i}" aria-label="Tirar ${escapar(porId[m].titulo)} do repertório">✕</button>
              </span>
            </li>`).join('')}
        </ol>
        ${opcoes(r) ? `<div class="linha">
          <label class="sr" for="rep-add-${r.id}">Adicionar música ao repertório</label>
          <select id="rep-add-${r.id}" data-adicionar="${r.id}"><option value="">+ Adicionar música…</option>${opcoes(r)}</select>
        </div>` : ''}
        <div class="linha">
          ${musicas.length ? `<a class="botao principal" href="estudio.html?id=${musicas[0]}&rep=${r.id}">${icone('play')} Tocar ao vivo</a>` : ''}
          <button class="botao redondo perigo" data-apagar-rep="${r.id}" aria-label="Apagar o repertório ${escapar(r.nome)}" title="Apagar repertório">${icone('lixo')}</button>
        </div>
      </article>`;
    }).join('')}
    </div>`;

  $('novo-repertorio').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nome = $('nome-repertorio').value.trim() || 'Novo repertório';
    await db.salvarRepertorio({ id: db.novoId(), nome, musicas: [], criadoEm: Date.now() });
    mostrarRepertorios(projetos);
  });

  const editar = async (id, fn) => {
    const r = await db.lerRepertorio(id);
    r.musicas = r.musicas.filter((m) => porId[m]);
    fn(r);
    await db.salvarRepertorio(r);
    await mostrarRepertorios(projetos);
  };
  area.querySelectorAll('[data-rep]').forEach((card) => {
    const id = card.dataset.rep;
    card.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      const i = Number(b.dataset.subir ?? b.dataset.descer ?? b.dataset.tirar);
      if (b.dataset.subir != null) await editar(id, (r) => r.musicas.splice(i - 1, 2, r.musicas[i], r.musicas[i - 1]));
      if (b.dataset.descer != null) await editar(id, (r) => r.musicas.splice(i, 2, r.musicas[i + 1], r.musicas[i]));
      if (b.dataset.tirar != null) await editar(id, (r) => r.musicas.splice(i, 1));
      if (b.dataset.apagarRep != null) {
        if (!confirm('Apagar este repertório? As músicas continuam em "Minhas músicas".')) return;
        await db.apagarRepertorio(id);
        avisar('Repertório apagado.');
        mostrarRepertorios(projetos);
      }
    });
    card.querySelector('[data-adicionar]')?.addEventListener('change', (e) => {
      if (e.target.value) editar(id, (r) => r.musicas.push(e.target.value));
    });
    card.querySelector('[data-renomear]').addEventListener('change', (e) => {
      editar(id, (r) => { r.nome = e.target.value.trim() || r.nome; });
    });
  });
}
