// Tela "Minhas músicas": envio, separação e lista de projetos.
import { decodificarArquivo, formatarTempo, formatarBytes } from './audio-util.js';
import { separarAudio, cancelarSeparacao } from './separador.js';
import { contarBlocos } from './separacao-core.js';
import * as db from './armazenamento.js';
import { avisar, icone, escapar } from './ui.js';
import { desenharOnda } from './onda.js';
import { registrar, botaoInstalar, receberArquivos } from './instalar.js';
import { podeSeparar, ehCelular } from './limites.js';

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

async function processar(arquivo) {
  if (ocupado) return avisar('Espere a música atual terminar.', 'erro');
  if (!arquivo.type.startsWith('audio/') && !/\.(mp3|wav|m4a|ogg|flac|aac|opus)$/i.test(arquivo.name)) {
    return avisar('Escolha um arquivo de áudio (MP3, WAV, M4A, OGG ou FLAC).', 'erro');
  }
  ocupado = true;
  envio.setAttribute('aria-busy', 'true');
  const titulo = arquivo.name.replace(/\.[^.]+$/, '');
  try {
    mostrarProgresso('Lendo o arquivo…', 2, arquivo.name);
    const audio = await decodificarArquivo(arquivo);
    const estimativa = await navigator.storage?.estimate?.().catch(() => null);
    const motivo = podeSeparar(audio.duracao, { memoriaGB: navigator.deviceMemory, celular: ehCelular(), estimativa });
    if (motivo) throw new Error(motivo);

    const blocos = contarBlocos(audio.esquerdo.length);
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
      } else if (m.tipo === 'progresso') {
        const resta = (m.segundos / m.feito) * (m.total - m.feito);
        mostrarProgresso('Separando as faixas…', 11 + (m.feito / m.total) * 86,
          `${m.feito} de ${m.total} partes · falta cerca de ${formatarTempo(resta)}`);
      } else if (m.tipo === 'aviso') {
        $('proc-detalhe').textContent = m.mensagem;
      }
    });

    mostrarProgresso('Salvando…', 99, '');
    const projeto = { id: db.novoId(), titulo, duracao: audio.duracao, criadoEm: Date.now(), motor, faixas };
    await db.salvarProjeto(projeto);
    avisar('Pronto! Abrindo o estúdio…', 'ok');
    location.href = `estudio.html?id=${projeto.id}`;
  } catch (e) {
    $('processando').hidden = true;
    if (e.message === 'cancelado') avisar('Separação cancelada.');
    else avisar(e.message || 'Não foi possível separar a música.', 'erro');
  } finally {
    ocupado = false;
    envio.removeAttribute('aria-busy');
  }
}

// ---------- Lista ----------
async function listar() {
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
