// Recursos de "ao vivo" no estúdio: análise (BPM, compasso, tom, partes),
// click e guia falada como canais do mixer, contagem antes de tocar,
// mudança de tom, editor de partes e exportação da VS (.zip).
import { NOMES_PARTES, nomeCompasso, nomeTom, numerarPartes, compassos } from './analise-core.js';
import { SONS_CLICK, gerarContagem } from './click-core.js';
import { analisarMusica, transporFaixa, montarVS, faixaDeClick, faixaDeGuia, carregarPalavras, VOZES_GUIA } from './ferramentas.js';
import { formatarTempo } from './audio-util.js';
import { avisar, icone, escapar, baixarArquivo, nomeArquivo } from './ui.js';

const $ = (id) => document.getElementById(id);
const TAXA = 44100;
const VERSAO_ANALISE = 3; // 2: voz que é só vazamento não conta; 3: sem parte curta/Final repetido
const PADRAO = { semitons: 0, som: 'classico', acento: true, subdivisao: false, voz: 'masculina', contagem: 1,
  vs: { separadas: true, click: true, guia: true, lr: true, contagem: 1, pular: true } };
// Contagem era sim/não (desligada por padrão); agora é 0, 1 ou 2 compassos, com 1 por padrão.
const compassosDe = (v) => (v === true || v === false || v == null ? 1 : Math.max(0, Math.min(2, Number(v) || 0)));

export function iniciarAoVivo({ projeto, mixer, faixasBlob, salvar }) {
  const aj = projeto.ajustes = { ...PADRAO, ...projeto.ajustes, vs: { ...PADRAO.vs, ...projeto.ajustes?.vs } };
  aj.contagem = compassosDe(aj.contagem);
  aj.vs.contagem = compassosDe(aj.vs.contagem);
  let analise = projeto.analise?.versao === VERSAO_ANALISE ? projeto.analise : null;
  const duracao = () => mixer.duracao || projeto.duracao;
  const grade = () => analise && { bpm: analise.bpm, compasso: analise.compasso, primeiroTempo: analise.primeiroTempo };
  const durCompasso = () => (60 / analise.bpm) * analise.compasso;
  const blobsAtuais = { ...faixasBlob };
  const cacheTom = new Map([[0, { ...faixasBlob }]]);

  let entregarPicos = (p) => { projeto.picosDetalhados = p; };

  // ---------- Estado de análise ----------
  function status(texto, pct = null) {
    $('analise-status').hidden = !texto;
    $('analise-texto').textContent = texto || '';
    $('analise-barra').hidden = pct == null;
    if (pct != null) $('analise-barra').firstElementChild.style.width = `${pct}%`;
  }

  async function analisar() {
    $('reanalisar').disabled = true;
    const fases = { lendo: 'Lendo as faixas…', andamento: 'Achando o andamento (BPM)…', tom: 'Achando o tom…', compasso: 'Achando o compasso…', partes: 'Separando as partes…' };
    const pesos = { andamento: 55, tom: 70, compasso: 80, partes: 90 };
    status('Analisando a música…', 2);
    try {
      const { analise: r, picos } = await analisarMusica(faixasBlob, (m) => {
        if (m.fase === 'lendo') status(fases.lendo, 2 + (m.feito / m.total) * 45);
        else if (fases[m.fase]) status(fases[m.fase], pesos[m.fase]);
      });
      analise = { ...r, versao: VERSAO_ANALISE };
      projeto.analise = analise;
      entregarPicos(picos);
      salvar();
      status('');
      avisar(`Análise pronta: ${analise.bpm} BPM, ${nomeCompasso(analise.compasso)}, tom ${analise.tom.nome}.`, 'ok');
    } catch (e) {
      status(`Não consegui analisar: ${e.message}. Ajuste o BPM à mão.`);
      analise = { versao: VERSAO_ANALISE, bpm: 120, compasso: 4, primeiroTempo: 0, tom: { tonica: 0, menor: false, nome: '?' }, partes: [{ inicio: 0, nome: 'intro', numero: null, pular: false }] };
    } finally {
      $('reanalisar').disabled = false;
    }
    tudoMudou();
  }

  // ---------- Click e guia nos canais do mixer ----------
  let timerRetorno = null, vezRetorno = 0;
  function atualizarRetorno() {
    clearTimeout(timerRetorno);
    timerRetorno = setTimeout(async () => {
      if (!analise) return;
      const dur = duracao();
      const vez = ++vezRetorno;
      const mapa = {};
      try {
        const op = { som: aj.som, acento: aj.acento, subdivisao: aj.subdivisao };
        mapa.click = await faixaDeClick({ grade: grade(), duracao: dur, op, taxa: TAXA });
        const palavras = await carregarPalavras(aj.voz);
        mapa.guia = await faixaDeGuia({ grade: grade(), duracao: dur, partes: analise.partes, palavras, taxa: TAXA });
      } catch (e) { avisar(e.message, 'erro'); }
      if (vez === vezRetorno) await mixer.trocar(mapa); // mudou de novo no meio: vale o último
    }, 250);
  }

  // ---------- Contagem antes de tocar ----------
  let contando = null;
  mixer.cancelarContagem = () => { contando?.cancelar(); contando = null; };

  async function tocarOuPausar() {
    if (mixer.tocando || contando) { mixer.pausar(); return; }
    if (!aj.contagem || !analise) return mixer.tocar();
    const ctx = mixer.ctx;
    if (ctx.state === 'suspended') await ctx.resume();
    const g = { ...grade(), bpm: analise.bpm * mixer.velocidade };
    const canalClick = mixer.canais.get('click'), canalGuia = mixer.canais.get('guia');
    let palavras = null;
    if (mixer.ativo(canalGuia)) { try { palavras = await carregarPalavras(aj.voz); } catch { /* só click */ } }
    const atual = parteEm(mixer.tempo);
    const noInicio = atual && Math.abs(analise.partes[atual.i].inicio - mixer.tempo) < 0.3 ? analise.partes[atual.i].nome : null;
    const { click, guia } = gerarContagem(g, aj, palavras, noInicio, ctx.sampleRate, aj.contagem);
    const fontes = [];
    const t0 = ctx.currentTime + 0.06;
    for (const [dados, canal] of [[click, canalClick], [guia, canalGuia]]) {
      if (!mixer.ativo(canal)) continue;
      const buf = ctx.createBuffer(1, dados.length, ctx.sampleRate);
      buf.copyToChannel(dados, 0);
      const src = ctx.createBufferSource();
      const vol = ctx.createGain();
      vol.gain.value = canal.nivel;
      src.buffer = buf;
      src.connect(vol).connect(mixer.monitor);
      src.start(t0);
      fontes.push(src);
    }
    let timer;
    contando = { cancelar: () => { clearTimeout(timer); fontes.forEach((s) => { try { s.stop(); } catch { /* já parou */ } }); } };
    mixer._avisar();
    const espera = (t0 + click.length / ctx.sampleRate - ctx.currentTime) * 1000 - (ctx.outputLatency || ctx.baseLatency || 0) * 500;
    timer = setTimeout(() => { contando = null; mixer.tocar().catch((e) => avisar(e.message, 'erro')); }, Math.max(0, espera));
  }

  // ---------- Tom ----------
  let processandoTom = false;
  async function aplicarTom(semitons) {
    if (processandoTom) return;
    processandoTom = true;
    $('tom').disabled = true;
    try {
      if (!cacheTom.has(semitons)) {
        const novos = { bateria: faixasBlob.bateria };
        const nomes = Object.keys(faixasBlob).filter((n) => n !== 'bateria');
        for (const [i, n] of nomes.entries()) {
          $('tom-status').textContent = `mudando… ${i + 1}/${nomes.length}`;
          novos[n] = await transporFaixa(faixasBlob[n], semitons);
        }
        cacheTom.set(semitons, novos);
        // Guarda só o tom atual e o original para não pesar na memória.
        for (const k of cacheTom.keys()) if (k !== 0 && k !== semitons) cacheTom.delete(k);
      }
      const novos = cacheTom.get(semitons);
      Object.assign(blobsAtuais, novos);
      await mixer.trocar(novos);
      aj.semitons = semitons;
      salvar();
      if (semitons) avisar(`Tom ${semitons > 0 ? '+' : ''}${semitons}: ${nomeAtual()}.`, 'ok');
    } catch (e) {
      avisar(`Não consegui mudar o tom: ${e.message}`, 'erro');
      $('tom').value = aj.semitons;
    } finally {
      processandoTom = false;
      $('tom').disabled = false;
      $('tom-status').textContent = '';
    }
  }
  const nomeAtual = () => (analise?.tom?.nome && analise.tom.nome !== '?' ? nomeTom(analise.tom.tonica, analise.tom.menor, aj.semitons) : `${aj.semitons > 0 ? '+' : ''}${aj.semitons}`);

  function preencherTom() {
    const t = analise?.tom;
    $('tom').innerHTML = Array.from({ length: 13 }, (_, i) => i - 6).map((s) => {
      const nome = t && t.nome !== '?' ? nomeTom(t.tonica, t.menor, s) : '';
      const rot = s === 0 ? `${nome || 'Original'}${nome ? ' (original)' : ''}` : `${s > 0 ? '+' : '−'}${Math.abs(s)}${nome ? ` · ${nome}` : ''}`;
      return `<option value="${s}" ${s === aj.semitons ? 'selected' : ''}>${rot}</option>`;
    }).join('');
  }
  $('tom').addEventListener('change', (e) => aplicarTom(Number(e.target.value)));

  // ---------- Partes ----------
  const corParte = (nome) => `var(--parte-${nome}, var(--cor-destaque))`;
  const rotulo = (p) => `${NOMES_PARTES[p.nome] || p.nome}${p.numero ? ` ${p.numero}` : ''}`;
  function fimDe(i) { return analise.partes[i + 1]?.inicio ?? duracao(); }
  function parteEm(t) {
    if (!analise) return null;
    let i = analise.partes.length - 1;
    while (i > 0 && analise.partes[i].inicio > t + 0.01) i--;
    return { i, parte: analise.partes[i] };
  }

  function desenharBarra() {
    const dur = duracao();
    $('partes').innerHTML = analise ? analise.partes.map((p, i) => {
      const a = p.inicio / dur, b = fimDe(i) / dur;
      return `<button class="parte ${p.pular ? 'pulada' : ''}" data-ir="${i}" style="left:${a * 100}%;width:${(b - a) * 100}%;--cor-parte:${corParte(p.nome)}" title="${escapar(rotulo(p))} · ${formatarTempo(p.inicio)}${p.pular ? ' (pulada)' : ''}"><span>${escapar(rotulo(p))}</span></button>`;
    }).join('') : '';
    marcarAtual();
  }
  let ultimaAtual = -1;
  function marcarAtual() {
    const a = parteEm(mixer.tempo);
    if (!a || a.i === ultimaAtual) return;
    ultimaAtual = a.i;
    document.querySelectorAll('#partes .parte, #lista-partes li').forEach((el) => el.classList.toggle('atual', Number(el.dataset.ir ?? el.dataset.i) === a.i));
  }

  function desenharLista() {
    if (!analise) { $('lista-partes').innerHTML = ''; return; }
    const opcoes = (sel) => Object.entries(NOMES_PARTES).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v}</option>`).join('');
    $('lista-partes').innerHTML = analise.partes.map((p, i) => `
      <li data-i="${i}" style="--cor-parte:${corParte(p.nome)}" class="${p.pular ? 'pulada' : ''}">
        <button class="botao tempo-parte" data-ir-lista="${i}" title="Ir para esta parte">${formatarTempo(p.inicio)}</button>
        <label class="sr" for="nome-parte-${i}">Nome da parte ${i + 1}</label>
        <select id="nome-parte-${i}" data-nome="${i}">${opcoes(p.nome)}</select>
        <span class="suave numero-parte">${p.numero || ''}</span>
        <span class="acoes-parte">
          ${i ? `<button class="botao redondo" data-mover="${i}" data-dir="-1" aria-label="Começar 1 compasso antes" title="1 compasso antes">‹</button>
          <button class="botao redondo" data-mover="${i}" data-dir="1" aria-label="Começar 1 compasso depois" title="1 compasso depois">›</button>` : ''}
          <button class="botao" data-pular="${i}" aria-pressed="${p.pular}" title="Pular esta parte ao tocar e na VS">Pular</button>
          <button class="botao" data-loop-parte="${i}" title="Repetir esta parte">${icone('loop')}</button>
          ${i ? `<button class="botao redondo perigo" data-apagar-parte="${i}" aria-label="Apagar parte ${escapar(rotulo(p))}" title="Juntar com a anterior">${icone('lixo')}</button>` : ''}
        </span>
      </li>`).join('');
    ultimaAtual = -1;
    marcarAtual();
  }

  function partesMudaram() {
    numerarPartes(analise.partes);
    projeto.analise = analise;
    mixer.definirPulos(analise.partes.map((p, i) => (p.pular ? { a: p.inicio, b: fimDe(i) } : null)).filter(Boolean));
    desenharBarra();
    desenharLista();
    atualizarRetorno();
    salvar();
  }

  $('partes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ir]');
    if (b) mixer.irPara(analise.partes[b.dataset.ir].inicio);
  });
  $('lista-partes').addEventListener('change', (e) => {
    const i = e.target.dataset.nome;
    if (i == null) return;
    analise.partes[i].nome = e.target.value;
    partesMudaram();
  });
  $('lista-partes').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset, P = analise.partes;
    if (d.irLista != null) mixer.irPara(P[d.irLista].inicio);
    if (d.mover != null) {
      const i = Number(d.mover), passo = durCompasso() * Number(d.dir);
      const novo = P[i].inicio + passo;
      if (novo <= P[i - 1].inicio + 0.1 || novo >= fimDe(i) - 0.1) return avisar('A parte ficaria sem compassos.', 'erro');
      P[i].inicio = Math.round(novo * 1000) / 1000;
      partesMudaram();
    }
    if (d.pular != null) {
      P[d.pular].pular = !P[d.pular].pular;
      if (P.every((p) => p.pular)) { P[d.pular].pular = false; return avisar('Deixe pelo menos uma parte tocando.', 'erro'); }
      partesMudaram();
    }
    if (d.loopParte != null) {
      const i = Number(d.loopParte);
      mixer.definirLoop(P[i].inicio, fimDe(i));
      mixer.irPara(P[i].inicio);
      avisar(`Repetindo ${rotulo(P[i])}.`);
    }
    if (d.apagarParte != null) {
      P.splice(Number(d.apagarParte), 1);
      partesMudaram();
    }
  });
  $('nova-parte').addEventListener('click', () => {
    if (!analise) return;
    const inicios = compassos(analise.primeiroTempo, 60 / analise.bpm, analise.compasso, duracao());
    const t = inicios.reduce((m, x) => (Math.abs(x - mixer.tempo) < Math.abs(m - mixer.tempo) ? x : m), 0);
    if (analise.partes.some((p) => Math.abs(p.inicio - t) < 0.05)) return avisar('Já existe uma parte começando neste compasso.', 'erro');
    if (t <= 0.05) return avisar('Toque até o compasso onde a parte começa e clique de novo.', 'erro');
    analise.partes.push({ inicio: Math.round(t * 1000) / 1000, nome: 'verso', numero: null, pular: false });
    analise.partes.sort((a, b) => a.inicio - b.inicio);
    partesMudaram();
    avisar(`Parte nova em ${formatarTempo(t)}. Escolha o nome na lista.`, 'ok');
  });

  // ---------- Grade (BPM, compasso, "1") ----------
  function gradeMudou() {
    projeto.analise = analise;
    preencherGrade();
    atualizarRetorno();
    salvar();
    mixer._avisar();
  }
  function preencherGrade() {
    if (!analise) return;
    $('bpm').value = analise.bpm;
    $('compasso').value = analise.compasso;
    $('info-grade').textContent = `${analise.bpm} BPM · ${nomeCompasso(analise.compasso)}`;
  }
  $('bpm').addEventListener('change', (e) => {
    const v = Number(e.target.value);
    if (!(v >= 30 && v <= 300)) { preencherGrade(); return avisar('Use um BPM entre 30 e 300.', 'erro'); }
    analise.bpm = Math.round(v * 100) / 100;
    gradeMudou();
  });
  const somarBpm = (f) => { analise.bpm = Math.round(Math.min(300, Math.max(30, f(analise.bpm))) * 100) / 100; gradeMudou(); };
  $('bpm-menos').addEventListener('click', () => somarBpm((b) => b - 1));
  $('bpm-mais').addEventListener('click', () => somarBpm((b) => b + 1));
  $('bpm-metade').addEventListener('click', () => somarBpm((b) => b / 2));
  $('bpm-dobro').addEventListener('click', () => somarBpm((b) => b * 2));
  $('compasso').addEventListener('change', (e) => { analise.compasso = Number(e.target.value); gradeMudou(); });
  $('marcar-um').addEventListener('click', () => {
    // Pequena compensação do tempo de reação quando a música está tocando.
    analise.primeiroTempo = Math.max(0, Math.round((mixer.tempo - (mixer.tocando ? 0.08 : 0)) * 10000) / 10000);
    gradeMudou();
    avisar(`O "1" agora está em ${formatarTempo(analise.primeiroTempo)}.`, 'ok');
  });
  $('um-antes').addEventListener('click', () => { analise.primeiroTempo = Math.max(0, analise.primeiroTempo - 0.01); gradeMudou(); });
  $('um-depois').addEventListener('click', () => { analise.primeiroTempo += 0.01; gradeMudou(); });
  let toques = [];
  $('tap').addEventListener('click', () => {
    const t = performance.now();
    toques = toques.filter((x) => t - x < 3000).concat(t);
    if (toques.length >= 4) {
      const intervalos = toques.slice(1).map((x, i) => x - toques[i]);
      analise.bpm = Math.round(60000 / (intervalos.reduce((s, x) => s + x, 0) / intervalos.length));
      gradeMudou();
    } else $('info-grade').textContent = `Continue tocando… (${toques.length})`;
  });
  $('reanalisar').addEventListener('click', () => {
    if (analise && !confirm('Analisar de novo? As partes e o BPM que você ajustou serão trocados.')) return;
    analisar();
  });

  // ---------- Opções de click, guia e contagem ----------
  $('som').innerHTML = Object.entries(SONS_CLICK).map(([k, v]) => `<option value="${k}" ${k === aj.som ? 'selected' : ''}>${v}</option>`).join('');
  $('voz').innerHTML = Object.entries(VOZES_GUIA).map(([k, v]) => `<option value="${k}" ${k === aj.voz ? 'selected' : ''}>${v}</option>`).join('');
  $('acento').checked = aj.acento;
  $('subdivisao').checked = aj.subdivisao;
  $('contagem-antes').value = String(aj.contagem);
  for (const [id, chave] of [['som', 'som'], ['voz', 'voz']]) $(id).addEventListener('change', (e) => { aj[chave] = e.target.value; salvar(); atualizarRetorno(); });
  for (const [id, chave] of [['acento', 'acento'], ['subdivisao', 'subdivisao']]) $(id).addEventListener('change', (e) => { aj[chave] = e.target.checked; salvar(); atualizarRetorno(); });
  $('contagem-antes').addEventListener('change', (e) => { aj.contagem = Number(e.target.value); salvar(); });

  // ---------- VS ----------
  for (const k of Object.keys(PADRAO.vs)) {
    const el = $(`vs-${k}`);
    const ehLista = el.tagName === 'SELECT';
    if (ehLista) el.value = String(aj.vs[k]); else el.checked = aj.vs[k];
    el.addEventListener('change', () => { aj.vs[k] = ehLista ? Number(el.value) : el.checked; salvar(); });
  }
  let exportando = false;
  $('baixar-vs').addEventListener('click', async () => {
    if (exportando || !analise) return;
    const op = { ...aj.vs, som: aj.som, acento: aj.acento, subdivisao: aj.subdivisao, titulo: projeto.titulo, tom: nomeAtual() };
    if (!op.separadas && !op.click && !op.guia && !op.lr) return avisar('Escolha pelo menos um tipo de arquivo.', 'erro');
    exportando = true;
    $('baixar-vs').disabled = true;
    const prog = (texto, pct) => { $('vs-progresso').hidden = false; $('vs-texto').textContent = texto; $('vs-barra').firstElementChild.style.width = `${pct}%`; };
    try {
      prog('Preparando…', 3);
      const palavras = await carregarPalavras(aj.voz);
      const volumes = {};
      for (const [n, c] of mixer.canais) if (!c.retorno) volumes[n] = mixer.ativo(c) ? c.nivel : 0;
      const zip = await montarVS({ faixas: { ...blobsAtuais }, volumes, grade: grade(), partes: analise.partes, duracao: duracao(), palavras, op }, (m) => {
        if (m.fase === 'faixa') prog(`Preparando as faixas… ${m.feito + 1}/${m.total}`, 8 + (m.feito / m.total) * 80);
        if (m.fase === 'zip') prog('Juntando no .zip…', 92);
      });
      prog('Pronto!', 100);
      baixarArquivo(zip, `${nomeArquivo(projeto.titulo)} - VS ${analise.bpm} BPM ${nomeArquivo(nomeAtual())}.zip`);
      avisar('VS baixada.', 'ok');
    } catch (e) {
      avisar(`Não consegui montar a VS: ${e.message}`, 'erro');
    } finally {
      exportando = false;
      $('baixar-vs').disabled = false;
      setTimeout(() => { $('vs-progresso').hidden = true; }, 1500);
    }
  });

  // ---------- Juntando tudo ----------
  function tudoMudou() {
    preencherGrade();
    preencherTom();
    partesMudaram();
    $('aba-vs').classList.toggle('sem-analise', !analise);
  }
  mixer.aoMudar(() => $('tocar').classList.toggle('contando', !!contando));
  mixer.aoAndar(marcarAtual);
  window.addEventListener('resize', desenharBarra);

  if (analise) tudoMudou(); else { preencherTom(); analisar(); }
  if (aj.semitons) aplicarTom(aj.semitons);

  /**
   * Pula para a próxima parte (delta 1) ou para a anterior (-1), ignorando as puladas.
   * Para trás: se já passou mais de 2 s do começo da parte atual, volta ao começo dela.
   */
  function irParaParte(delta) {
    if (!analise) return null;
    const P = analise.partes;
    const a = parteEm(mixer.tempo)?.i ?? 0;
    let alvo;
    if (delta < 0 && mixer.tempo - P[a].inicio > 2) alvo = a;
    else {
      alvo = a + delta;
      while (P[alvo]?.pular) alvo += delta;
    }
    if (alvo < 0 || alvo >= P.length) return null;
    mixer.irPara(P[alvo].inicio);
    return rotulo(P[alvo]);
  }

  return {
    tocarOuPausar,
    irParaParte,
    contando: () => !!contando,
    analisado: () => !!analise,
    /** A análise abre as 6 faixas e já devolve a onda detalhada de cada uma. */
    aoTerPicos: (fn) => { entregarPicos = fn; },
    /** Posições (0–1) dos começos de compasso para desenhar a grade na onda. */
    marcas: () => {
      if (!analise) return null;
      const dur = duracao();
      return compassos(analise.primeiroTempo, 60 / analise.bpm, analise.compasso, dur).map((t) => t / dur);
    },
  };
}
