// Mixer de estudo: toca as 6 faixas juntas com volume, mudo e solo por faixa,
// velocidade sem mudar o tom (preservesPitch do navegador), loop A-B,
// partes puladas e canais de retorno (click e guia) que não entram no vídeo.
// A saída das faixas também vai para um MediaStream, usado pela gravação de vídeo.

const TOLERANCIA_SYNC = 0.06; // segundos de diferença aceitos entre faixas
const TOLERANCIA_RETORNO = 0.025; // click e guia precisam de sincronia mais justa
const CONFERIR_SYNC = 250;   // ms entre conferências (a cada quadro era trabalho à toa)
const ESPERA_AJUSTE = 1000;  // ms sem mexer de novo numa faixa recém-ajustada: em aparelho lento,
                             // reposicionar sem parar engasgava o som em vez de acertar

export class Mixer {
  /** @param retorno nomes dos canais de retorno (só no fone, fora do solo e do vídeo) */
  constructor(faixas, { retorno = [] } = {}) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new Ctx({ latencyHint: 'interactive' });
    this.mestre = this.ctx.createGain();
    this.saidaGravacao = this.ctx.createMediaStreamDestination();
    this.mestre.connect(this.ctx.destination);
    this.mestre.connect(this.saidaGravacao);
    this.monitor = this.ctx.createGain();
    this.monitor.connect(this.ctx.destination);
    this.canais = new Map();
    this.loop = { ativo: false, a: 0, b: 0 };
    this.pulos = [];
    this._vez = 0;
    this.velocidade = 1;
    this.tocando = false;
    this.ouvintes = new Set();
    this.ouvintesPosicao = new Set();
    this._ultimaConferencia = 0;
    this.urls = [];

    for (const [nome, blob] of Object.entries(faixas)) this._criarCanal(nome, blob, retorno.includes(nome));
    this.lider = [...this.canais.values()][0].el;
    this.lider.addEventListener('ended', () => this.pausar());
    this._loopVisual = this._loopVisual.bind(this);
  }

  _criarCanal(nome, blob, eRetorno) {
    const el = new Audio();
    el.preload = 'auto';
    el.preservesPitch = true;
    el.mozPreservesPitch = true;
    el.webkitPreservesPitch = true;
    if (blob) el.src = this._url(blob);
    const fonte = this.ctx.createMediaElementSource(el);
    const volume = this.ctx.createGain();
    const corte = this.ctx.createGain();
    fonte.connect(volume).connect(corte).connect(eRetorno ? this.monitor : this.mestre);
    this.canais.set(nome, { el, volume, corte, mudo: false, solo: false, nivel: 1, retorno: eRetorno, vazio: !blob });
  }

  _url(blob) {
    const url = URL.createObjectURL(blob);
    this.urls.push(url);
    return url;
  }

  /** Troca o áudio de alguns canais (tom novo, click novo) sem perder a posição. */
  async trocar(mapa) {
    const carregar = (nome, blob) => new Promise((resolve) => {
      const c = this.canais.get(nome);
      const antigo = c.el.src;
      c.el.addEventListener('loadedmetadata', resolve, { once: true });
      c.el.addEventListener('error', resolve, { once: true });
      c.el.src = this._url(blob);
      c.vazio = false;
      if (antigo?.startsWith('blob:')) { URL.revokeObjectURL(antigo); this.urls = this.urls.filter((u) => u !== antigo); }
    });
    // Só canais de retorno (click, guia): troca com a música tocando, sem parar.
    if (Object.keys(mapa).every((n) => this.canais.get(n).retorno)) {
      await Promise.all(Object.entries(mapa).map(([n, blob]) => carregar(n, blob)));
      for (const n of Object.keys(mapa)) {
        const { el } = this.canais.get(n);
        el.currentTime = this.tempo;
        el.playbackRate = this.velocidade;
        if (this.tocando) el.play().catch(() => {});
      }
      this._avisar();
      return;
    }
    // Faixas da música (tom): pausa, troca e retoma.
    const tocava = this.tocando;
    const t = this.tempo;
    if (tocava) this.pausar();
    const vez = this._vez;
    await Promise.all(Object.entries(mapa).map(([n, blob]) => carregar(n, blob)));
    this.irPara(t);
    // Se a pessoa apertou tocar/pausar durante a troca, vale o que ela fez.
    if (tocava && this._vez === vez) await this.tocar();
  }

  /** Trechos [{a,b}] que a reprodução pula (partes marcadas como "pular"). */
  definirPulos(pulos) { this.pulos = pulos; this._avisar(); }

  get duracao() { return this.lider.duration || 0; }
  get tempo() { return this.lider.currentTime || 0; }

  /** Algo mudou (tocar, pausar, mudo, loop, posição pedida pela pessoa…). */
  aoMudar(fn) { this.ouvintes.add(fn); return () => this.ouvintes.delete(fn); }
  /** Só a música andou: chamado a cada quadro enquanto toca. Manter leve. */
  aoAndar(fn) { this.ouvintesPosicao.add(fn); return () => this.ouvintesPosicao.delete(fn); }
  _avisar() { for (const fn of this.ouvintes) fn(this); this._andou(); }
  _andou() { for (const fn of this.ouvintesPosicao) fn(this); }

  /** Espera todas as faixas abrirem. Se uma falhar ao abrir (o WebKit às vezes falha
   *  à toa e acerta na tentativa seguinte), tenta de novo antes de desistir. */
  async pronto() {
    const abrir = (nome, el) => new Promise((resolve, reject) => {
      let tentativas = 0;
      const ok = () => { el.removeEventListener('error', falhou); resolve(); };
      const falhou = () => {
        if (++tentativas > 3) { el.removeEventListener('loadedmetadata', ok); reject(new Error(`Este navegador não conseguiu abrir a faixa "${nome}". Recarregue a página.`)); return; }
        setTimeout(() => el.load(), 150 * tentativas);
      };
      if (el.readyState >= 1) return resolve();
      el.addEventListener('loadedmetadata', ok, { once: true });
      el.addEventListener('error', falhou);
      if (el.error) falhou();
    });
    await Promise.all([...this.canais].filter(([, c]) => !c.vazio).map(([nome, c]) => abrir(nome, c.el)));
  }

  // `_vez` muda a cada tocar/pausar: o último toque da pessoa sempre vale,
  // mesmo que um play() anterior ainda esteja começando.
  async tocar() {
    const vez = ++this._vez;
    this.tocando = true; // já marca: um 2º toque logo em seguida é "pausar"
    this._avisar();
    try {
      if (this.ctx.state === 'suspended') await this.ctx.resume();
      if (this.loop.ativo && (this.tempo < this.loop.a || this.tempo >= this.loop.b)) this.irPara(this.loop.a);
      const t = this.tempo;
      const ativos = [...this.canais.values()].filter((c) => !c.vazio);
      for (const { el } of ativos) { el.currentTime = t; el.playbackRate = this.velocidade; }
      const r = await Promise.allSettled(ativos.map(({ el }) => el.play()));
      // Click/guia trocando de áudio bem nesta hora cancelam o próprio play() (AbortError);
      // a troca já os põe para tocar. Só falha de verdade se uma faixa da música não tocar.
      const falha = r.find((x, i) => x.status === 'rejected' && !(ativos[i].retorno && x.reason?.name === 'AbortError'));
      if (falha) throw falha.reason;
    } catch (e) {
      if (vez !== this._vez) return; // pausado enquanto começava: não é erro
      this.tocando = false;
      this._avisar();
      throw e;
    }
    if (vez !== this._vez) return;
    requestAnimationFrame(this._loopVisual);
    this._avisar();
  }

  pausar() {
    this._vez++;
    for (const { el } of this.canais.values()) el.pause();
    this.tocando = false;
    this.cancelarContagem?.();
    this._avisar();
  }

  irPara(seg) {
    const t = Math.max(0, Math.min(seg, this.duracao || seg));
    for (const c of this.canais.values()) if (!c.vazio) c.el.currentTime = t;
    this._avisar();
  }

  definirVelocidade(v) {
    this.velocidade = v;
    for (const { el } of this.canais.values()) el.playbackRate = v;
    this._avisar();
  }

  definirVolume(nome, v) {
    const c = this.canais.get(nome);
    c.nivel = v;
    c.volume.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015);
    this._avisar();
  }

  definirVolumeGeral(v) { this.mestre.gain.setTargetAtTime(v, this.ctx.currentTime, 0.015); }

  alternarMudo(nome) { const c = this.canais.get(nome); c.mudo = !c.mudo; this._aplicarCortes(); }
  alternarSolo(nome) { const c = this.canais.get(nome); c.solo = !c.solo; this._aplicarCortes(); }

  // Atalhos de estudo: "tirar" uma faixa (ex.: tocar junto sem a guitarra).
  // Os canais de retorno (click, guia) não mudam com os atalhos.
  _faixas() { return [...this.canais].filter(([, c]) => !c.retorno); }
  so(nome) { for (const [n, c] of this._faixas()) { c.solo = n === nome; c.mudo = false; } this._aplicarCortes(); }
  sem(nome) { for (const [n, c] of this._faixas()) { c.solo = false; c.mudo = n === nome; } this._aplicarCortes(); }
  restaurar() { for (const [, c] of this._faixas()) { c.solo = false; c.mudo = false; } this._aplicarCortes(); }

  ativo(c) {
    if (c.retorno) return !c.mudo;
    const algumSolo = this._faixas().some(([, x]) => x.solo);
    return algumSolo ? c.solo : !c.mudo;
  }

  _aplicarCortes() {
    for (const c of this.canais.values()) {
      const ativo = this.ativo(c);
      c.corte.gain.setTargetAtTime(ativo ? 1 : 0, this.ctx.currentTime, 0.015);
    }
    this._avisar();
  }

  definirLoop(a, b) {
    if (b - a < 0.5) return false;
    this.loop = { ativo: true, a, b };
    this._avisar();
    return true;
  }

  desligarLoop() { this.loop.ativo = false; this._avisar(); }

  _loopVisual() {
    if (!this.tocando) return;
    const t = this.tempo;
    const pulo = this.pulos.find((p) => t >= p.a && t < p.b - 0.05);
    if (this.loop.ativo && t >= this.loop.b) {
      this.irPara(this.loop.a);
    } else if (pulo && !(this.loop.ativo && pulo.a < this.loop.b && pulo.b > this.loop.a)) {
      this.irPara(pulo.b);
    } else this._conferirSync();
    this._andou();
    requestAnimationFrame(this._loopVisual);
  }

  _conferirSync() {
    const agora = performance.now();
    if (agora - this._ultimaConferencia < CONFERIR_SYNC) return;
    this._ultimaConferencia = agora;
    for (const c of this.canais.values()) {
      if (c.vazio || c.el === this.lider || c.el.seeking || agora - (c.ajustadoEm || 0) < ESPERA_AJUSTE) continue;
      const t = this.tempo;
      if (Math.abs(c.el.currentTime - t) > (c.retorno ? TOLERANCIA_RETORNO : TOLERANCIA_SYNC)) { c.el.currentTime = t; c.ajustadoEm = agora; }
    }
  }

  destruir() {
    this.pausar();
    for (const { el } of this.canais.values()) { el.removeAttribute('src'); el.load(); }
    this.urls.forEach((u) => URL.revokeObjectURL(u));
    this.ctx.close();
  }
}
