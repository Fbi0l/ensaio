// Tela do estúdio: mixer das 6 faixas + click e guia, loop A-B, velocidade, tom,
// partes e VS (em ao-vivo.js) e gravação de vídeo.
import * as db from './armazenamento.js';
import { Mixer } from './mixer.js';
import { Gravador, abrirCamera, fecharCamera, listarDispositivos, extensao } from './gravador.js';
import { formatarTempo } from './audio-util.js';
import { desenharOnda, criarCursor } from './onda.js';
import { avisar, abas, icone, escapar, baixarArquivo, nomeArquivo, NOMES_FAIXAS, ORDEM_FAIXAS } from './ui.js';
import { iniciarAoVivo } from './ao-vivo.js';
import { registrar } from './instalar.js';
import { criarTrilhas } from './trilhas.js';
import { calcularPicos, emWav } from './ferramentas.js';
import { iniciarControleAoVivo } from './controle-ao-vivo.js';

const $ = (id) => document.getElementById(id);
const LIMIAR_SILENCIO = 0.004;

$('logo').innerHTML = icone('musica');
$('inicio').innerHTML = icone('voltar');
$('ic-loop').innerHTML = icone('loop');
$('baixar-todas').innerHTML = `${icone('baixar')} Baixar todas as faixas (WAV)`;
$('ligar-camera').innerHTML = `${icone('camera')} Ligar câmera`;

const id = new URLSearchParams(location.search).get('id');
const projeto = id && await db.lerProjeto(id);
if (!projeto) {
  document.querySelector('main').innerHTML = '<div class="vazio vidro">Música não encontrada neste aparelho. <a href="./">Voltar para Minhas músicas</a></div>';
  throw new Error('projeto inexistente');
}
document.title = `${projeto.titulo} · Ensaio`;
$('titulo').textContent = projeto.titulo;

const faixasBlob = Object.fromEntries(ORDEM_FAIXAS.map((n) => [n, projeto.faixas[n].wav]));
const RETORNO = { click: 'Click', guia: 'Guia' };
const mixer = new Mixer({ ...faixasBlob, click: null, guia: null }, { retorno: Object.keys(RETORNO) });
try { await mixer.pronto(); } catch (e) {
  document.querySelector('main').innerHTML = '<div class="vazio vidro"></div>';
  document.querySelector('main .vazio').textContent = e.message;
  throw e;
}
registrar({ ocupado: () => mixer.tocando });

let timerSalvar = null;
function salvar() {
  clearTimeout(timerSalvar);
  timerSalvar = setTimeout(() => db.salvarProjeto(projeto).catch(() => avisar('Não consegui salvar os ajustes neste aparelho.', 'erro')), 600);
}

// ---------- Canais ----------
$('canais').innerHTML = ORDEM_FAIXAS.map((n) => {
  const silenciosa = projeto.faixas[n].nivel < LIMIAR_SILENCIO;
  return `
  <article class="canal vidro ${silenciosa ? 'silencioso' : ''}" style="--cor-faixa:var(--faixa-${n})" data-faixa="${n}">
    <header>
      <h3><i aria-hidden="true"></i>${NOMES_FAIXAS[n]}</h3>
      <button class="botao redondo" data-baixar="${n}" aria-label="Baixar faixa ${NOMES_FAIXAS[n]}" title="Baixar WAV">${icone('baixar')}</button>
    </header>
    ${silenciosa ? '<span class="suave" style="font-size:.78rem">Quase vazia nesta música</span>' : ''}
    <label class="sr" for="vol-${n}">Volume de ${NOMES_FAIXAS[n]}</label>
    <input type="range" id="vol-${n}" min="0" max="1.5" step="0.01" value="1" data-volume="${n}">
    <div class="botoes">
      <button class="botao mudo" data-mudo="${n}" aria-pressed="false" title="Silenciar">Mudo</button>
      <button class="botao solo" data-solo="${n}" aria-pressed="false" title="Ouvir só esta">Solo</button>
    </div>
  </article>`;
}).join('') + Object.entries(RETORNO).map(([n, nome]) => `
  <article class="canal vidro retorno" style="--cor-faixa:var(--faixa-${n})" data-faixa="${n}">
    <header><h3><i aria-hidden="true"></i>${nome}</h3><span class="chip" title="Só no seu fone: não entra no vídeo">retorno</span></header>
    <label class="sr" for="vol-${n}">Volume de ${nome}</label>
    <input type="range" id="vol-${n}" min="0" max="1.5" step="0.01" value="1" data-volume="${n}">
    <div class="botoes">
      <button class="botao mudo" data-mudo="${n}" aria-pressed="false" title="Silenciar">Mudo</button>
    </div>
  </article>`).join('');

$('canais').addEventListener('input', (e) => {
  const n = e.target.dataset.volume;
  if (n) mixer.definirVolume(n, Number(e.target.value));
});
$('canais').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.mudo) mixer.alternarMudo(b.dataset.mudo);
  if (b.dataset.solo) mixer.alternarSolo(b.dataset.solo);
  if (b.dataset.baixar) baixarFaixa(b.dataset.baixar);
});
// As faixas podem estar guardadas compactadas (Opus): na hora de baixar, sai WAV.
async function baixarFaixa(n) {
  try {
    baixarArquivo(await emWav(faixasBlob[n]), `${nomeArquivo(projeto.titulo)} - ${NOMES_FAIXAS[n].replace('/', '-')}.wav`);
  } catch (e) { avisar(`Não consegui preparar a faixa: ${e.message}`, 'erro'); }
}
$('baixar-todas').addEventListener('click', async () => {
  for (const n of ORDEM_FAIXAS) {
    await baixarFaixa(n);
    await new Promise((r) => setTimeout(r, 400));
  }
});

const ATALHOS = [
  ['Tudo', () => mixer.restaurar()],
  ['Sem voz (karaokê)', () => mixer.sem('voz')],
  ['Sem guitarra', () => mixer.sem('guitarra')],
  ['Sem baixo', () => mixer.sem('baixo')],
  ['Sem bateria', () => mixer.sem('bateria')],
  ['Sem piano', () => mixer.sem('piano')],
  ['Só a voz', () => mixer.so('voz')],
];
$('atalhos').innerHTML = ATALHOS.map(([t], i) => `<button class="botao" data-atalho="${i}">${t}</button>`).join('');
$('atalhos').addEventListener('click', (e) => {
  const b = e.target.closest('[data-atalho]');
  if (b) ATALHOS[b.dataset.atalho][1]();
});

// ---------- Transporte ----------
const aoVivo = iniciarAoVivo({ projeto, mixer, faixasBlob, salvar });
const tocarOuPausar = () => Promise.resolve(aoVivo.tocarOuPausar()).catch((e) => avisar(e.name === 'NotAllowedError' ? 'Toque em ▶ para começar.' : e.message, 'erro'));
$('tocar').addEventListener('click', tocarOuPausar);
$('inicio').addEventListener('click', () => mixer.irPara(mixer.loop.ativo ? mixer.loop.a : 0));

let pontoA = null;
$('marcar-a').addEventListener('click', () => marcarA());
$('marcar-b').addEventListener('click', () => marcarB());
$('loop').addEventListener('click', () => alternarLoop());

function marcarA() { pontoA = mixer.tempo; if (mixer.loop.ativo && mixer.loop.b > pontoA + 0.5) mixer.definirLoop(pontoA, mixer.loop.b); avisar(`Início do loop em ${formatarTempo(pontoA)}`); render(); }
function marcarB() {
  const b = mixer.tempo;
  const a = pontoA ?? 0;
  if (!mixer.definirLoop(a, b)) return avisar('Marque o fim do loop depois do início (A).', 'erro');
  avisar(`Loop de ${formatarTempo(a)} a ${formatarTempo(b)}`);
}
function alternarLoop() {
  if (mixer.loop.ativo) mixer.desligarLoop();
  else if (mixer.loop.b > mixer.loop.a) mixer.definirLoop(mixer.loop.a, mixer.loop.b);
  else avisar('Marque A e B durante a música para criar o loop.');
}

$('velocidade').addEventListener('input', (e) => {
  const v = Number(e.target.value);
  mixer.definirVelocidade(v);
  $('vel-valor').textContent = `${Math.round(v * 100)}%`;
});

// Onda: clicar/arrastar para mudar a posição
const onda = $('onda');
const posicaoDe = (ev) => {
  const r = onda.getBoundingClientRect();
  return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * mixer.duracao;
};
onda.addEventListener('pointerdown', (ev) => {
  onda.setPointerCapture(ev.pointerId);
  mixer.irPara(posicaoDe(ev));
  const mover = (e) => mixer.irPara(posicaoDe(e));
  onda.addEventListener('pointermove', mover);
  onda.addEventListener('pointerup', () => onda.removeEventListener('pointermove', mover), { once: true });
});
onda.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault(); e.stopPropagation();
    mixer.irPara(mixer.tempo + (e.key === 'ArrowRight' ? 5 : -5));
  }
});

// Pedal/teclado do modo ao vivo (e barra do repertório quando veio de um).
const tratarPedal = await iniciarControleAoVivo({ projeto, mixer, aoVivo, tocarOuPausar });

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
  const emBotao = !!e.target.closest('button') && (e.key === ' ' || e.key === 'Enter');
  if (tratarPedal(e, emBotao) || emBotao) return;
  const k = e.key.toLowerCase();
  if (k === ' ') { e.preventDefault(); tocarOuPausar(); }
  else if (k === 'arrowright') mixer.irPara(mixer.tempo + 5);
  else if (k === 'arrowleft') mixer.irPara(mixer.tempo - 5);
  else if (k === 'home') mixer.irPara(mixer.loop.ativo ? mixer.loop.a : 0);
  else if (k === 'a') marcarA();
  else if (k === 'b') marcarB();
  else if (k === 'l') alternarLoop();
});

// ---------- Faixas separadas (uma linha por instrumento) ----------
const trilhas = criarTrilhas($('trilhas'), {
  ordem: ORDEM_FAIXAS, nomes: NOMES_FAIXAS, mixer,
  picos: Object.fromEntries(ORDEM_FAIXAS.map((n) => [n, projeto.faixas[n].picos])),
});
const verTrilhas = (mostrar) => {
  $('trilhas').hidden = !mostrar;
  $('ver-trilhas').setAttribute('aria-pressed', mostrar);
  $('ver-trilhas').classList.toggle('ligado', mostrar);
  try { localStorage.setItem('ensaio-trilhas', mostrar ? '1' : '0'); } catch { /* sem armazenamento */ }
  render();
};
$('ver-trilhas').addEventListener('click', () => verTrilhas($('trilhas').hidden));
// Onda detalhada (muito mais pontos): vem da análise ou é calculada no worker uma vez só
// e fica guardada. Refazer a cada abertura descompactava as 6 faixas de novo.
function receberPicos(picos) {
  projeto.picosDetalhados = picos;
  trilhas.atualizarPicos(picos);
  render();
}
if (projeto.picosDetalhados) trilhas.atualizarPicos(projeto.picosDetalhados);
else if (aoVivo.analisado()) {
  (async () => {
    const picos = {};
    for (const n of ORDEM_FAIXAS) {
      try { picos[n] = await calcularPicos(faixasBlob[n]); } catch { continue; /* esta fica com a onda resumida */ }
      trilhas.atualizarPicos({ [n]: picos[n] });
      render();
    }
    if (Object.keys(picos).length === ORDEM_FAIXAS.length) { projeto.picosDetalhados = picos; salvar(); }
  })();
}
aoVivo.aoTerPicos(receberPicos);

const cartoes = new Map([...mixer.canais.keys()].map((n) => {
  const el = document.querySelector(`.canal[data-faixa="${n}"]`);
  return [n, { el, mudo: el.querySelector('[data-mudo]'), solo: el.querySelector('[data-solo]') }];
}));
const cursorOnda = criarCursor(onda);

/** A cada quadro enquanto toca: só o tempo e os cursores (nada de redesenhar ondas). */
let segundoMostrado = -1;
function andar() {
  const dur = mixer.duracao || projeto.duracao;
  const t = mixer.tempo;
  const progresso = dur ? t / dur : 0;
  cursorOnda(progresso);
  if (!$('trilhas').hidden) trilhas.posicionar(progresso);
  const seg = Math.floor(t);
  if (seg === segundoMostrado) return;
  segundoMostrado = seg;
  $('tempo').textContent = `${formatarTempo(t)} / ${formatarTempo(dur)}`;
  onda.setAttribute('aria-valuenow', Math.round(progresso * 100));
  onda.setAttribute('aria-valuetext', formatarTempo(t));
}

/** Quando algo muda (tocar, mudo, loop, tamanho da tela…): botões e ondas. */
let chaveOnda = '';
function render() {
  const dur = mixer.duracao || projeto.duracao;
  const tocar = $('tocar');
  const emCurso = mixer.tocando || aoVivo.contando();
  // Só troca o ícone quando o estado muda: trocar a cada quadro apagava o símbolo
  // entre o apertar e o soltar, e o toque no centro do botão não virava clique.
  const estado = emCurso ? 'pause' : 'play';
  if (tocar.dataset.icone !== estado) {
    tocar.dataset.icone = estado;
    tocar.innerHTML = icone(estado);
    tocar.setAttribute('aria-label', emCurso ? 'Pausar' : 'Tocar');
  }
  $('loop').setAttribute('aria-pressed', mixer.loop.ativo);
  $('loop').classList.toggle('ligado', mixer.loop.ativo);
  $('marcar-a').classList.toggle('ligado', pontoA != null);

  const ativas = new Set();
  for (const [n, c] of mixer.canais) {
    const ativa = mixer.ativo(c);
    if (ativa) ativas.add(n);
    const cartao = cartoes.get(n);
    cartao.el.classList.toggle('inativo', !ativa);
    cartao.mudo.setAttribute('aria-pressed', c.mudo);
    cartao.solo?.setAttribute('aria-pressed', c.solo);
  }
  const loop = mixer.loop.ativo ? { a: mixer.loop.a / dur, b: mixer.loop.b / dur }
    : (pontoA != null ? { a: pontoA / dur, b: pontoA / dur + 0.002 } : null);
  const marcas = aoVivo.marcas();
  const cv = $('canvas-onda');
  // Arrastar volume ou posição também passa por aqui: só redesenha se a onda mudou mesmo.
  const chave = JSON.stringify([cv.clientWidth, cv.clientHeight, devicePixelRatio, [...ativas], loop, marcas?.length, marcas?.[0], marcas?.at(-1)]);
  if (chave !== chaveOnda) { chaveOnda = chave; desenharOnda(cv, projeto.faixas, { ativas, loop, marcas }); }
  if (!$('trilhas').hidden) trilhas.desenhar({ loop, ativas, marcas });
  segundoMostrado = -1;
  andar();
}
mixer.aoMudar(render);
mixer.aoAndar(andar);
window.addEventListener('resize', render);
let mostrarTrilhas = true;
try { mostrarTrilhas = localStorage.getItem('ensaio-trilhas') !== '0'; } catch { /* padrão: mostrar */ }
verTrilhas(mostrarTrilhas);

// ---------- Abas ----------
document.body.dataset.aba = 'mixer';
abas($('abas'), (valor) => {
  document.body.dataset.aba = valor;
  for (const v of ['mixer', 'vs', 'gravar', 'videos']) $(`aba-${v}`).hidden = v !== valor;
  if (valor !== 'gravar') desligarCamera();
  if (valor === 'videos') listarVideos();
});

// ---------- Gravação ----------
let stream = null;
let gravador = null;
let contando = false;

$('gravar').innerHTML = `${icone('gravar')} Gravar`;
$('ligar-camera').addEventListener('click', () => (stream ? desligarCamera() : ligarCamera()));
for (const idSel of ['sel-camera', 'sel-mic', 'sel-formato']) $(idSel).addEventListener('change', () => stream && ligarCamera());
$('vol-musica').addEventListener('input', ajustarGanhos);
$('vol-mic').addEventListener('input', ajustarGanhos);
$('gravar').addEventListener('click', () => (gravador?.gravando || contando ? pararGravacao() : iniciarGravacao()));

function ajustarGanhos() {
  gravador?.ajustar({ musica: Number($('vol-musica').value), microfone: Number($('vol-mic').value) });
}

async function ligarCamera() {
  if (gravador?.gravando) return;
  const vertical = $('sel-formato').value === 'v';
  try {
    desligarCamera();
    stream = await abrirCamera({ cameraId: $('sel-camera').value || undefined, microfoneId: $('sel-mic').value || undefined, vertical });
  } catch (e) {
    return avisar(e.message, 'erro');
  }
  $('previa').srcObject = stream;
  $('sem-camera').classList.add('oculto');
  $('palco').classList.toggle('vertical', vertical);
  $('ligar-camera').innerHTML = `${icone('camera')} Desligar câmera`;
  $('gravar').disabled = false;
  gravador = new Gravador(mixer, stream);
  ajustarGanhos();
  await preencherDispositivos();
  medir();
}

function desligarCamera() {
  if (gravador?.gravando) pararGravacao();
  gravador?.desligar();
  gravador = null;
  fecharCamera(stream);
  stream = null;
  $('previa').srcObject = null;
  $('sem-camera').classList.remove('oculto');
  $('ligar-camera').innerHTML = `${icone('camera')} Ligar câmera`;
  $('gravar').disabled = true;
}

async function preencherDispositivos() {
  const { cameras, microfones } = await listarDispositivos();
  const atualCam = stream?.getVideoTracks()[0]?.getSettings().deviceId;
  const atualMic = stream?.getAudioTracks()[0]?.getSettings().deviceId;
  const opcoes = (lista, atual, rotulo) => lista.map((d, i) =>
    `<option value="${escapar(d.deviceId)}" ${d.deviceId === atual ? 'selected' : ''}>${escapar(d.label || `${rotulo} ${i + 1}`)}</option>`).join('');
  $('sel-camera').innerHTML = opcoes(cameras, atualCam, 'Câmera');
  $('sel-mic').innerHTML = opcoes(microfones, atualMic, 'Microfone');
}

function medir() {
  if (!gravador) { $('medidor').style.width = '0'; return; }
  $('medidor').style.width = `${Math.min(100, gravador.nivelMicrofone() * 140)}%`;
  if (gravador.gravando) $('rec-tempo').textContent = formatarTempo(gravador.segundos);
  requestAnimationFrame(medir);
}

async function iniciarGravacao() {
  if (!gravador) return;
  mixer.pausar();
  if (mixer.loop.ativo) mixer.irPara(mixer.loop.a);
  $('gravar').innerHTML = `${icone('parar')} Parar`;
  if ($('contar').checked) {
    contando = true;
    const c = $('contagem');
    c.classList.remove('oculto');
    for (let n = 3; n > 0 && contando; n--) { c.textContent = n; await new Promise((r) => setTimeout(r, 1000)); }
    c.classList.add('oculto');
    if (!contando) return;
    contando = false;
  }
  try {
    gravador.iniciar();
    $('rec').classList.remove('oculto');
    await mixer.tocar();
  } catch (e) {
    avisar(e.message, 'erro');
    pararGravacao();
  }
}

let parando = false;
async function pararGravacao() {
  if (contando) { contando = false; $('contagem').classList.add('oculto'); $('gravar').innerHTML = `${icone('gravar')} Gravar`; return; }
  if (parando || !gravador?.gravando) return;
  parando = true;
  mixer.pausar();
  const res = await gravador.parar();
  parando = false;
  $('rec').classList.add('oculto');
  $('gravar').innerHTML = `${icone('gravar')} Gravar`;
  if (!res || res.duracao < 1) return;
  try {
    await db.salvarGravacao({ id: db.novoId(), projetoId: projeto.id, blob: res.blob, tipo: res.tipo, duracao: res.duracao, criadoEm: Date.now() });
    avisar('Vídeo salvo em “Vídeos”.', 'ok');
    contarVideos();
  } catch {
    avisar('Sem espaço para salvar o vídeo. Baixando direto…', 'erro');
    baixarArquivo(res.blob, `${nomeArquivo(projeto.titulo)}.${extensao(res.tipo)}`);
  }
}
// Pausar a música (ou ela acabar) encerra a gravação.
mixer.aoMudar(() => { if (gravador?.gravando && !mixer.tocando) pararGravacao(); });

// ---------- Vídeos ----------
let urlsVideos = [];
async function contarVideos() {
  const n = (await db.listarGravacoes(projeto.id)).length;
  $('qtd-videos').textContent = n ? `(${n})` : '';
}
async function listarVideos() {
  urlsVideos.forEach((u) => URL.revokeObjectURL(u));
  urlsVideos = [];
  const lista = await db.listarGravacoes(projeto.id);
  $('videos').innerHTML = lista.length ? lista.map((g) => {
    const url = URL.createObjectURL(g.blob);
    urlsVideos.push(url);
    return `<article class="cartao vidro">
      <video src="${url}" controls playsinline preload="metadata"></video>
      <p class="suave" style="margin:0;font-size:.85rem">${new Date(g.criadoEm).toLocaleString('pt-BR')} · ${formatarTempo(g.duracao)} · ${extensao(g.tipo).toUpperCase()}</p>
      <div class="linha">
        <button class="botao principal" data-baixar-video="${g.id}">${icone('baixar')} Baixar</button>
        <button class="botao redondo perigo" data-apagar-video="${g.id}" aria-label="Apagar vídeo" title="Apagar">${icone('lixo')}</button>
      </div></article>`;
  }).join('') : '<div class="vazio vidro suave" style="grid-column:1/-1">Nenhum vídeo ainda. Grave na aba “Gravar vídeo”.</div>';
  $('videos').onclick = async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const g = lista.find((x) => x.id === (b.dataset.baixarVideo || b.dataset.apagarVideo));
    if (b.dataset.baixarVideo) baixarArquivo(g.blob, `${nomeArquivo(projeto.titulo)} - ${new Date(g.criadoEm).toISOString().slice(0, 16).replace(/[T:]/g, '-')}.${extensao(g.tipo)}`);
    if (b.dataset.apagarVideo && confirm('Apagar este vídeo? Não dá para desfazer.')) {
      await db.apagarGravacao(g.id);
      listarVideos(); contarVideos();
    }
  };
}
contarVideos();

window.addEventListener('pagehide', () => { desligarCamera(); mixer.destruir(); });
