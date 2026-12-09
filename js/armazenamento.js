// Biblioteca local (IndexedDB): as faixas e os vídeos ficam no aparelho
// do usuário. Nada de áudio vai para servidor (privacidade e custo zero).

const NOME = 'ensaio';
const VERSAO = 1;
let conexao = null;

function abrir() {
  if (conexao) return conexao;
  conexao = new Promise((resolve, reject) => {
    const req = indexedDB.open(NOME, VERSAO);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('projetos')) db.createObjectStore('projetos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('gravacoes')) {
        const g = db.createObjectStore('gravacoes', { keyPath: 'id' });
        g.createIndex('projetoId', 'projetoId');
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return conexao;
}

async function operar(loja, modo, acao) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(loja, modo);
    const req = acao(tx.objectStore(loja));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Sem espaço para salvar.'));
  });
}

export const novoId = () => crypto.randomUUID();

export const salvarProjeto = (p) => operar('projetos', 'readwrite', (s) => s.put(p));
export const lerProjeto = (id) => operar('projetos', 'readonly', (s) => s.get(id));
export const listarProjetos = async () =>
  ((await operar('projetos', 'readonly', (s) => s.getAll())) || []).sort((a, b) => b.criadoEm - a.criadoEm);

export async function apagarProjeto(id) {
  const gravs = await listarGravacoes(id);
  for (const g of gravs) await apagarGravacao(g.id);
  return operar('projetos', 'readwrite', (s) => s.delete(id));
}

export const salvarGravacao = (g) => operar('gravacoes', 'readwrite', (s) => s.put(g));
export const apagarGravacao = (id) => operar('gravacoes', 'readwrite', (s) => s.delete(id));
export const listarGravacoes = async (projetoId) =>
  ((await operar('gravacoes', 'readonly', (s) => s.index('projetoId').getAll(projetoId))) || [])
    .sort((a, b) => b.criadoEm - a.criadoEm);

export async function pedirArmazenamentoPersistente() {
  try { return await navigator.storage?.persist?.(); } catch { return false; }
}

export async function espacoUsado() {
  try {
    const e = await navigator.storage.estimate();
    return { usado: e.usage || 0, cota: e.quota || 0 };
  } catch { return { usado: 0, cota: 0 }; }
}
