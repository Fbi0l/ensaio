// Biblioteca local (IndexedDB): as faixas e os vídeos ficam no aparelho
// do usuário. Nada de áudio vai para servidor (privacidade e custo zero).

const NOME = 'ensaio';
const VERSAO = 3; // 2: separação que continua de onde parou (trabalhos + pedacos); 3: repertórios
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
      // Separação em andamento: o arquivo original e cada pedaço pronto (Blobs por faixa),
      // para continuar depois se a aba for fechada ou o navegador a puser para dormir.
      if (!db.objectStoreNames.contains('trabalhos')) db.createObjectStore('trabalhos', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('pedacos')) db.createObjectStore('pedacos', { keyPath: ['trabalho', 'bloco'] });
      // Repertórios: listas de músicas para o culto/show, tocadas em sequência.
      if (!db.objectStoreNames.contains('repertorios')) db.createObjectStore('repertorios', { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      // Outra aba abriu uma versão nova do banco: esta fecha a conexão para não travar a atualização.
      db.onversionchange = () => { db.close(); conexao = null; };
      resolve(db);
    };
    req.onerror = () => { conexao = null; reject(req.error); };
    req.onblocked = () => { conexao = null; reject(new Error('Feche as outras abas do Ensaio e recarregue esta página (o app foi atualizado).')); };
  });
  return conexao;
}

// O Safari na janela privada não guarda Blobs no IndexedDB e rejeita sem dizer o motivo (erro null).
const NAO_GUARDOU = 'O navegador não deixou guardar a música. Numa janela privada/anônima (Safari) o áudio não pode ser guardado: abra o Ensaio numa janela normal. Se não for isso, falta espaço no aparelho.';
const erroDe = (tx, req) => tx.error || req?.error || new Error(NAO_GUARDOU);

async function operar(loja, modo, acao) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(loja, modo);
    const req = acao(tx.objectStore(loja));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(erroDe(tx));
    tx.onabort = () => reject(erroDe(tx));
  });
}

export const novoId = () => crypto.randomUUID();

export const salvarProjeto = (p) => operar('projetos', 'readwrite', (s) => s.put(p));

// ---------- Repertórios ----------
export const salvarRepertorio = (r) => operar('repertorios', 'readwrite', (s) => s.put(r));
export const lerRepertorio = (id) => operar('repertorios', 'readonly', (s) => s.get(id));
export const listarRepertorios = async () => (await operar('repertorios', 'readonly', (s) => s.getAll())).sort((a, b) => b.criadoEm - a.criadoEm);
export const apagarRepertorio = (id) => operar('repertorios', 'readwrite', (s) => s.delete(id));

// ---------- Separação em andamento ----------
export const salvarTrabalho = (t) => operar('trabalhos', 'readwrite', (s) => s.put(t));
export const lerTrabalho = (id) => operar('trabalhos', 'readonly', (s) => s.get(id));
export const listarTrabalhos = () => operar('trabalhos', 'readonly', (s) => s.getAll());
const faixaDoTrabalho = (id) => IDBKeyRange.bound([id, 0], [id, Number.MAX_SAFE_INTEGER]);

/** Guarda um pedaço pronto e marca quantos já estão feitos, na mesma transação. */
export async function salvarPedaco(trabalho, bloco, faixas) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['pedacos', 'trabalhos'], 'readwrite');
    tx.objectStore('pedacos').put({ trabalho, bloco, faixas });
    const lojaT = tx.objectStore('trabalhos');
    const req = lojaT.get(trabalho);
    req.onsuccess = () => { if (req.result) lojaT.put({ ...req.result, feitos: bloco + 1, atualizadoEm: Date.now() }); };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(erroDe(tx));
    tx.onabort = () => reject(erroDe(tx));
  });
}

export const lerPedacos = (trabalho) => operar('pedacos', 'readonly', (s) => s.getAll(faixaDoTrabalho(trabalho)));

export async function apagarTrabalho(id) {
  const db = await abrir();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['pedacos', 'trabalhos'], 'readwrite');
    tx.objectStore('pedacos').delete(faixaDoTrabalho(id));
    tx.objectStore('trabalhos').delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(erroDe(tx));
  });
}
export const lerProjeto = (id) => operar('projetos', 'readonly', (s) => s.get(id));
export const listarProjetos = async () =>
  ((await operar('projetos', 'readonly', (s) => s.getAll())) || []).sort((a, b) => b.criadoEm - a.criadoEm);

export async function apagarProjeto(id) {
  const gravs = await listarGravacoes(id);
  for (const g of gravs) await apagarGravacao(g.id);
  // Sai também dos repertórios em que estava.
  for (const r of await listarRepertorios()) {
    if (r.musicas.includes(id)) await salvarRepertorio({ ...r, musicas: r.musicas.filter((m) => m !== id) });
  }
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
