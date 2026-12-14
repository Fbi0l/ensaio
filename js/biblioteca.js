// Tela "Minhas músicas": envio, separação e lista de projetos.
import { decodificarArquivo, formatarTempo, formatarBytes } from './audio-util.js';
import { separarAudio, cancelarSeparacao } from './separador.js';
import { podeCompactar, compactarFaixa } from './ferramentas.js';
import { contarBlocos } from './separacao-core.js';
import * as db from './armazenamento.js';
import { avisar, icone, escapar } from './ui.js';
import { desenharOnda } from './onda.js';
import { registrar, botaoInstalar, receberArquivos } from './instalar.js';
import { podeSeparar, ehCelular } from './limites.js';
import { mostrarRepertorios } from './repertorios.js';

const $ = (id) => document.getElementById(id);
let ocupado = false;

$('logo').innerHTML = icone('musica');
$('icone-envio').innerHTML = icone('mais');

db.pedirArmazenamentoPersistente();
registrar({ ocupado: () => ocupado });
botaoInstalar();

// ---------- Envio ----------
const envio = $('envio');
$('arquivo').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) processar(f); });
['dragenter', 'dragover'].forEach((t) => envio.addEventListener(t, (e) => { e.preventDefault(); envio.classList.add('arrastando'); }));
['dragleave', 'drop'].forEach((t) => envio.addEventListener(t, (e) => { e.preventDefault(); envio.classList.remove('arrastando'); }));
envio.addEventListener('drop', (e) => { const f = e.dataTransfer.files[0]; if (f) processar(f); });
$('cancelar').addEventListener('click', () => { cancelarSeparacao(); });
receberArquivos((f) => processar(f));

function mostrarProgresso(titulo, pct, detalhe) {
  $('processando').hidden = false;
  $('proc-titulo').textContent = titulo;
  const barra = $('proc-barra');
  barra.firstElementChild.style.width = `${pct}%`;
  barra.setAttribute('aria-valuenow', Math.round(pct));
  if (detalhe != null) $('proc-detalhe').textContent = detalhe;
}

/** Só para testes automáticos (localStorage 'ensaio-modelo-teste' = '1'): usa o modelo falso do worker. */
function modoTeste() {
  try { return localStorage.getItem('ensaio-modelo-teste') === '1'; } catch { return false; }
}

// ---------- Durante a separação: tela acesa, progresso no título, aviso ao fechar ----------
const tituloOriginal = document.title;
let travaTela = null;
async function manterTelaAcesa() {
  try { if (ocupado && document.visibilityState === 'visible') travaTela = await navigator.wakeLock?.request('screen'); } catch { /* sem suporte: segue */ }
}
document.addEventListener('visibilitychange', manterTelaAcesa);
window.addEventListener('beforeunload', (e) => { if (ocupado) { e.preventDefault(); e.returnValue = ''; } });

/**
 * @param arquivo File de áudio
 * @param retomar trabalho salvo (IndexedDB) de uma separação interrompida
 */
async function processar(arquivo, retomar = null) {
  if (ocupado) return avisar('Espere a música atual terminar.', 'erro');
  if (!arquivo.type.startsWith('audio/') && !/\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(arquivo.name)) {
    return avisar('Escolha um arquivo de áudio (MP3, WAV, M4A, OGG ou FLAC).', 'erro');
  }
  ocupado = true;
  envio.setAttribute('aria-busy', 'true');
  $('pendente')?.remove();
  manterTelaAcesa();
  const titulo = retomar?.titulo || arquivo.name.replace(/\.[^.]+$/, '');
  let trabalho = retomar;
  try {
    mostrarProgresso('Lendo o arquivo…', 2, arquivo.name);
    const audio = await decodificarArquivo(arquivo);
    const estimativa = await navigator.storage?.estimate?.().catch(() => null);
    const motivo = podeSeparar(audio.duracao, { memoriaGB: navigator.deviceMemory, celular: ehCelular(), estimativa });
    if (motivo) throw new Error(motivo);

    const blocos = contarBlocos(audio.esquerdo.length);
    if (!trabalho) {
      // Guarda o arquivo original: se a aba fechar ou dormir, dá para continuar depois.
      trabalho = { id: db.novoId(), titulo, nomeArquivo: arquivo.name, tipo: arquivo.type, arquivo, duracao: audio.duracao, total: blocos, feitos: 0, criadoEm: Date.now() };
      try { await db.salvarTrabalho(trabalho); } catch { trabalho = null; /* sem espaço: separa sem poder continuar */ }
    }
    const { faixas, motor } = await separarAudio(audio, (m) => {
      if (m.tipo === 'download') {
        if (m.doCache) mostrarProgresso('Modelo de IA pronto', 8, 'Carregado da memória do navegador.');
        else {
          const pct = m.total ? (m.feito / m.total) * 100 : 0;
          mostrarProgresso('Baixando o modelo de IA (só na primeira vez)…', 2 + pct * 0.08,
            `${formatarBytes(m.feito)}${m.total ? ` de ${formatarBytes(m.total)}` : ''}`);
        }
      } else if (m.tipo === 'fase' && m.fase === 'motor') {
        mostrarProgresso('Preparando o motor de IA…', 3, 'Baixando a biblioteca de processamento.');
      } else if (m.tipo === 'fase' && m.fase === 'iniciando') {
        mostrarProgresso('Iniciando o motor…', 10, m.motor === 'webgpu' ? 'Usando a placa de vídeo (rápido).' : 'Usando o processador (mais lento).');
      } else if (m.tipo === 'fase' && m.fase === 'separando') {
        mostrarProgresso('Separando as faixas…', 11, `0 de ${blocos} partes`);
      } else if (m.tipo === 'compactando') {
        mostrarProgresso('Compactando as faixas…', 97 + m.feito * 0.3, `${m.feito + 1} de ${m.total} · ocupa ~10x menos espaço`);
      } else if (m.tipo === 'retomando') {
        mostrarProgresso('Continuando de onde parou…', 11 + (m.feitos / m.total) * 86, `${m.feitos} de ${m.total} partes já estavam prontas`);
      } else if (m.tipo === 'progresso') {
        const novos = m.feito - (m.antes || 0);
        const resta = (m.segundos / Math.max(1, novos)) * (m.total - m.feito);
        const pct = Math.round((m.feito / m.total) * 100);
        document.title = `${pct}% · Separando — Ensaio`;
        mostrarProgresso('Separando as faixas…', 11 + (m.feito / m.total) * 86,
          `${m.feito} de ${m.total} partes · falta cerca de ${formatarTempo(resta)} · pode trocar de aba: se parar, continua de onde estava`);
      } else if (m.tipo === 'aviso') {
        $('proc-detalhe').textContent = m.mensagem;
      }
    }, { trabalho: trabalho?.id, compactar: podeCompactar(), modeloDeTeste: modoTeste() });

    mostrarProgresso('Salvando…', 99, '');
    const projeto = { id: db.novoId(), titulo, duracao: audio.duracao, criadoEm: Date.now(), motor, faixas };
    await db.salvarProjeto(projeto);
    if (trabalho) await db.apagarTrabalho(trabalho.id).catch(() => {});
    avisar('Pronto! Abrindo o estúdio…', 'ok');
    location.href = `estudio.html?id=${projeto.id}`;
  } catch (e) {
    $('processando').hidden = true;
    if (e.message === 'cancelado') {
      if (trabalho) await db.apagarTrabalho(trabalho.id).catch(() => {});
      avisar('Separação cancelada.');
    } else {
      avisar(`${e.message || 'Não foi possível separar a música.'}${trabalho?.feitos || trabalho ? ' O que já foi feito ficou guardado.' : ''}`, 'erro');
    }
  } finally {
    ocupado = false;
    envio.removeAttribute('aria-busy');
    document.title = tituloOriginal;
    travaTela?.release?.().catch(() => {});
    travaTela = null;
    listar();
  }
}

// ---------- Separação interrompida: continuar ou descartar ----------
async function mostrarPendente() {
  $('pendente')?.remove();
  if (ocupado) return;
  const trabalhos = await db.listarTrabalhos().catch(() => []);
  const t = trabalhos.sort((a, b) => (b.atualizadoEm || b.criadoEm) - (a.atualizadoEm || a.criadoEm))[0];
  if (!t) return;
  const pct = t.total ? Math.round(((t.feitos || 0) / t.total) * 100) : 0;
  const el = document.createElement('div');
  el.id = 'pendente';
  el.className = 'pendente vidro vidro-forte';
  el.setAttribute('role', 'status');
  el.innerHTML = `
    <div><strong>Separação pausada:</strong> ${escapar(t.titulo)} <span class="suave">· ${pct}% pronto</span></div>
    <div class="linha">
      <button class="botao principal" data-continuar>Continuar</button>
      <button class="botao" data-descartar>Descartar</button>
    </div>`;
  $('lista').before(el);
  el.querySelector('[data-continuar]').addEventListener('click', () => {
    processar(new File([t.arquivo], t.nomeArquivo, { type: t.tipo || t.arquivo.type }), t);
  });
  el.querySelector('[data-descartar]').addEventListener('click', async () => {
    await db.apagarTrabalho(t.id);
    el.remove();
    avisar('Separação descartada.');
  });
  // Se outras pausadas sobrarem (raro), ficam para depois desta.
}

// ---------- Lista ----------
async function listar() {
  mostrarPendente();
  const projetos = await db.listarProjetos();
  const lista = $('lista');
  if (!projetos.length) {
    lista.innerHTML = '<div class="vazio vidro suave" style="grid-column:1/-1">Nenhuma música ainda. Envie a primeira acima.</div>';
  } else {
    lista.innerHTML = projetos.map((p) => `
      <article class="cartao vidro revelar visivel">
        <h3>${escapar(p.titulo)}</h3>
        <canvas class="mini-onda" data-id="${p.id}" aria-hidden="true"></canvas>
        <p class="suave" style="margin:0;font-size:.85rem">${formatarTempo(p.duracao)} · ${new Date(p.criadoEm).toLocaleDateString('pt-BR')}</p>
        <div class="linha">
          <a class="botao principal" href="estudio.html?id=${p.id}">Abrir estúdio</a>
          <button class="botao redondo perigo" data-apagar="${p.id}" aria-label="Apagar ${escapar(p.titulo)}" title="Apagar">${icone('lixo')}</button>
        </div>
      </article>`).join('');
    for (const cv of lista.querySelectorAll('canvas')) {
      desenharOnda(cv, projetos.find((p) => p.id === cv.dataset.id).faixas);
    }
  }
  const { usado, cota } = await db.espacoUsado();
  $('espaco').textContent = usado ? `${formatarBytes(usado)} usados${cota ? ` de ${formatarBytes(cota)}` : ''}` : '';
  oferecerCompactar(projetos);
  mostrarRepertorios(projetos);
}

// ---------- Compactar músicas antigas (guardadas em WAV) ----------
async function oferecerCompactar(projetos) {
  $('compactar')?.remove();
  if (!podeCompactar() || ocupado) return;
  const ehWav = async (b) => String.fromCharCode(...new Uint8Array(await b.slice(0, 4).arrayBuffer())) === 'RIFF';
  const antigos = [];
  for (const p of projetos) if (await ehWav(Object.values(p.faixas)[0].wav)) antigos.push(p);
  if (!antigos.length) return;
  const total = antigos.reduce((s, p) => s + Object.values(p.faixas).reduce((x, f) => x + f.wav.size, 0), 0);
  const el = document.createElement('div');
  el.id = 'compactar';
  el.className = 'pendente vidro';
  el.innerHTML = `
    <div><strong>Liberar espaço:</strong> ${antigos.length === 1 ? '1 música está guardada' : `${antigos.length} músicas estão guardadas`} sem compactar (${formatarBytes(total)}). Compactando, ocupam ~10x menos.</div>
    <button class="botao principal" data-compactar>Compactar</button>`;
  $('lista').before(el);
  el.querySelector('[data-compactar]').addEventListener('click', async (ev) => {
    const bt = ev.currentTarget;
    bt.disabled = true;
    ocupado = true;
    let antes = 0, depois = 0;
    try {
      for (const [i, p] of antigos.entries()) {
        for (const [k, nome] of Object.keys(p.faixas).entries()) {
          bt.textContent = `Compactando ${i + 1}/${antigos.length} · faixa ${k + 1}/6…`;
          const f = p.faixas[nome];
          if (!(await ehWav(f.wav))) continue;
          const ogg = await compactarFaixa(f.wav);
          antes += f.wav.size; depois += ogg.size;
          p.faixas[nome] = { ...f, wav: ogg };
        }
        await db.salvarProjeto(p);
      }
      avisar(`Pronto: ${formatarBytes(antes)} viraram ${formatarBytes(depois)}.`, 'ok');
    } catch (e) {
      avisar(`Não consegui compactar: ${e.message}. O que já foi feito ficou salvo.`, 'erro');
    } finally {
      ocupado = false;
      listar();
    }
  });
}

$('lista').addEventListener('click', async (e) => {
  const b = e.target.closest('[data-apagar]');
  if (!b) return;
  if (!confirm('Apagar esta música, as faixas e os vídeos gravados com ela? Não dá para desfazer.')) return;
  await db.apagarProjeto(b.dataset.apagar);
  avisar('Música apagada.');
  listar();
});

listar();
